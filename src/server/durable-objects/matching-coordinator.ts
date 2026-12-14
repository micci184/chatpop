import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../../config/limits";
import { OPENING_HOURS, type OpeningHours } from "../../config/opening-hours";
import type { CountryCode } from "../../shared/geo";
import { openingStatus } from "../../shared/opening-hours";
import type { PassportFlags } from "../../shared/passport";
import {
  CloseCode,
  decodeClientEvent,
  encodeEvent,
  isFatalErrorCode,
  PING_FRAME,
  PONG_FRAME,
  PROTOCOL_VERSION,
} from "../../shared/protocol";
import type {
  ClientEvent,
  OnlineResponse,
  ProtocolErrorCode,
  ServerEvent,
} from "../../shared/types";
import { errorCategory } from "../error-category";
import {
  type Applied,
  addConnection,
  cancel,
  earliestQueueExpiry,
  emptyMatchingState,
  endChat,
  expireWaiters,
  type JoinContext,
  join,
  leave,
  type MatchingState,
  newMatchId,
  newReactionId,
  nextDeadline,
  nextPreferenceEnd,
  OVERDUE_RETRY_MS,
  type PairExclusion,
  pairOverdue,
  partnerOf,
  relay,
  relayReaction,
  relayTyping,
  removeConnection,
  restore,
  secureRandomIndex,
  type Transition,
  type TypingForwarded,
} from "../matching";
import { StampSecretError, signStamp } from "../passport/stamp";
import { isPassportRunning } from "../passport/switch";
import { isEmergencyStopOn } from "../security/emergency-stop";
import {
  admitConnect,
  admitErrorReply,
  admitFrame,
  DEFAULT_RATE_LIMITS,
  emptyLimitState,
  type RateLimitConfig,
  reactionRetryAfterMs,
  recordQueueExit,
  recordReaction,
  recordReport,
  recordSend,
  recordViolation,
  reportRetryAfterMs,
  requeueRetryAfterMs,
  type SessionLimitState,
  sendRetryAfterMs,
} from "../security/rate-limit";
import {
  type ErrorDetails,
  errorEvent,
  rejectUpgrade,
  safeClose,
  safeSend,
  sendFatalAndClose,
} from "../transport/frames";
import {
  type ConnectionAttachment,
  markEnded,
  newAttachment,
  parseConnectRequest,
  readAttachment,
  readSocket,
  writeAttachment,
} from "./connection";
import { LimitStore } from "./limit-store";
import { type SafetyLimits, SafetyStore } from "./safety-store";

/**
 * Why a connection ended. Every cause is a real connection loss (ADR-004): the queue entry or chat
 * ends. Hibernation is not a cause — sockets survive it and are restored in the constructor.
 */
export type ConnectionEndCause =
  | "closed"
  | "error"
  | "replaced"
  | "expired"
  | "invalid"
  | "violation";

/**
 * Error codes that count as a protocol violation (`LIMITS.violationRate`): malformed or rejected events
 * and limit hits. `queue_full` (the service is busy, not the client), `closed` (outside the opening
 * hours, HOURS-01) and `internal_error` (a server fault) do not.
 */
const VIOLATIONS: ReadonlySet<ProtocolErrorCode> = new Set<ProtocolErrorCode>([
  "invalid_frame",
  "frame_too_large",
  "unknown_event",
  "invalid_event",
  "message_invalid",
  "invalid_state",
  "stale_match",
  "rate_limited",
]);

/** How long the Coordinator reuses a counted online total (PRESENCE-01, docs/feature-expansion-plan.md §6.2). */
export const ONLINE_REUSE_MS = 10_000;

/**
 * Matching Coordinator Durable Object (SQLite-backed, plan §4 / §4.1).
 *
 * The MVP uses a single instance that owns the waiting queue, active pairs and every WebSocket.
 * I-07 implements the transport: Hibernation API accept, heartbeat auto-response, per-socket
 * attachments restored after hibernation, the one-connection-per-session policy, frame validation
 * and connection cleanup. I-08 adds matchmaking: the pure engine in `src/server/matching` owns the
 * queue and pair logic; this class only feeds it events and applies its results (`apply`). I-09 relays
 * `chat.send` to the partner resolved from the pair index (`relay`); relaying changes no state. I-11
 * relays `chat.typing` the same way (`relayTyping`), throttled in memory and never stored.
 *
 * Chat lifecycle (I-10): every end of a chat is the engine's single `endChat` transition, applied here
 * in one synchronous step — `chat.leave` (sender `chat.ended{left}`, partner `chat.ended{partner_left}`)
 * and every lost connection (`endConnection`: close, error, replacement, session expiry, invalid state;
 * partner `chat.ended{partner_disconnected}`). Both sides leave `MATCHED` together, so `chat.ended` reaches
 * each side at most once per match, and any later `chat.send` / `chat.leave` for that match is
 * `stale_match`: no `chat.message` can follow a `chat.ended`. An ended side stays `ENDED` with its last
 * match for block / report (never sent to anyone) until it joins the queue again; the server never starts
 * a new chat on its own.
 *
 * Atomicity invariant (ADR-003): every matching transition — join, cancel, pairing, ending a pair on
 * disconnect, restore — reads `this.matching`, computes the next state, writes the attachments of every
 * changed socket (both sides of a pair) and sends the resulting events in one synchronous step. There is
 * no `await` between reading and writing matching state, so the input gate cannot interleave another
 * event in the middle and no connection can be paired twice. Keep it that way: hooks called from a
 * transition (block exclusion, I-21; cooldown, I-20) must be synchronous, using in-memory data or the
 * synchronous DO SQLite API.
 *
 * Hibernation vs. connection loss: when the runtime evicts this object while sockets are open
 * (hibernation), the sockets stay connected and the next event re-runs the constructor, which restores
 * state from `ctx.getWebSockets()` + attachments and changes nothing on the wire. A closed or failed
 * socket instead arrives as `webSocketClose` / `webSocketError` and ends that connection. A deploy or
 * a DO restart disconnects every socket (clients see a non-4xxx close, protocol §6); nothing is resumed.
 *
 * Every connection the server ends is first marked ended in its attachment (`markEnded`) and then
 * closed. A socket can linger in `ctx.getWebSockets()` while CLOSING, so restores, frames and late
 * close events skip ended or non-OPEN sockets: the old connection can never act again.
 *
 * Expiry (I-12) is driven by the object's single alarm, because heartbeats are auto-responded and never
 * wake the object. Every deadline is multiplexed into it: the alarm is armed for the earliest
 * `sessionExpiresAt` (live attachments) / `queueExpiresAt` (in-memory queue, rebuilt from attachments
 * after hibernation) via `nextDeadline`, and re-armed after every change. A run ends expired sessions
 * (`session_expired`, close `4401`, in any state), sweeps connections memory still holds whose socket is
 * no longer live, and returns expired waiters to `IDLE` (`queue.left{expired}`). It acts only on what is
 * due at that moment, so a late or repeated alarm is harmless. The same checks run when a frame arrives
 * (session expiry for the sender, queue expiry for everyone), so the answer to an event never depends on
 * whether the alarm has run yet: an expired waiter is never matched and its `queue.cancel` is too late.
 * Rate limits and resource protection (I-20, `src/server/security/rate-limit.ts`) are per session and
 * survive hibernation: the session's counters ride in its live connection's attachment (written before
 * anything is sent, like the matching fields) and move to `LimitStore` (DO SQLite) between connections,
 * so a reload or reconnect does not reset them. Every frame that reaches the object counts toward
 * `frameRate` (excess dropped undecoded); `chat.send` toward `messageRate`; a stored `chat.report` toward
 * `reportRate`; every rejected or malformed event is a violation (`violationRate`, then
 * `policy_violation` / `4008`), and error replies are capped (`errorReplyRate`) so rejected events cannot
 * flood replies. Leaving the queue or a chat in any way starts the requeue cooldown (`apply`,
 * `endConnection`); connections per session are capped (`connectRate`).
 *
 * Block / report (I-21): both target the current match while `MATCHED` or the last one while `ENDED`. A block
 * is stored first and then, during a chat, ends it through `endChat` (sender `chat.ended{blocked}`, partner
 * `chat.ended{partner_left}`), then the sender gets `chat.blocked`. Matching never pairs two sessions with a block
 * between them in either direction (`joinContext`). A report is stored (or refused by its limits) without
 * changing matching state, and the sender gets `chat.reported`.
 *
 * Besides the alarm, the only DO storage is `session_limits` (I-20) and `blocks` / `reports` (I-21,
 * `SafetyStore`); every row has a deadline that is multiplexed into the alarm, which deletes it.
 *
 * Emergency stop (protocol §9): while `EMERGENCY_STOP` is on, upgrades are refused and every open socket
 * is ended with `service_unavailable` / `4503` the next time the object runs (construction, a frame, the
 * alarm).
 *
 * Never store or log chat message bodies, tokens, cookies, secrets or raw IPs in this object's
 * storage, WebSocket attachments or logs.
 */
export class MatchingCoordinator extends DurableObject<Env> {
  /** Queue and pair index, keyed by socket; rebuilt from attachments by `restoreConnections`. */
  private matching: MatchingState<WebSocket> = emptyMatchingState();
  /**
   * Typing throttle (I-11): the last `chat.typing` forwarded per connection. Memory only, never
   * persisted: lost on hibernation (which needs an idle object, longer than the interval anyway), and
   * dropped with the socket.
   */
  private typingForwarded = new WeakMap<WebSocket, TypingForwarded>();
  // Not folded into the per-session limit state (I-20): it is a per-match throttle that only drops
  // excess silently, and `frameRate` already bounds how many typing frames a session can send.

  /**
   * The per-session rate limits (`LIMITS`).
   *
   * @internal Test seam only, like `queueTimeoutMs`: integration tests shorten it on their own instance.
   */
  rateLimits: RateLimitConfig = DEFAULT_RATE_LIMITS;

  /**
   * Whether the emergency stop is on; read from `EMERGENCY_STOP` at construction (a configuration change
   * restarts the object).
   *
   * @internal Test seam only: integration tests turn it on for their own instance.
   */
  emergencyStop: boolean;

  /** Limit state of sessions between connections (DO SQLite). */
  private readonly limitStore: LimitStore;

  /**
   * How long a new queue entry may wait (`LIMITS.queueTimeoutMs`).
   *
   * @internal Test seam only: integration tests shorten it on their own instance (`runInDurableObject`)
   * to watch the real alarm fire. Production code never assigns it; it is not reachable from any request.
   */
  queueTimeoutMs: number = LIMITS.queueTimeoutMs;

  /**
   * How long waiters whose display languages differ are kept apart (`LIMITS.matchLocalePreferenceMs`).
   * @internal Test seam only, like `queueTimeoutMs`.
   */
  localePreferenceMs: number = LIMITS.matchLocalePreferenceMs;

  /**
   * How long a counted online total is reused (`ONLINE_REUSE_MS`, PRESENCE-01).
   * @internal Test seam only, like `queueTimeoutMs`.
   */
  onlineReuseMs: number = ONLINE_REUSE_MS;

  /**
   * The opening hours (`OPENING_HOURS`, HOURS-01): outside them `queue.join` is refused with `closed`.
   * @internal Test seam only, like `queueTimeoutMs`.
   */
  openingHours: OpeningHours = OPENING_HOURS;

  /**
   * Whether POP Passport runs (`PASSPORT.enabled` and `PASSPORT_STOP`, PASS-02); read at construction (a
   * configuration change restarts the object). While it does not, join flags are ignored and nothing is
   * decided or issued.
   *
   * @internal Test seam only, like `emergencyStop`.
   */
  passportRunning: boolean;

  /**
   * The stamp key (`PASSPORT_STAMP_SECRET`), used for nothing but signing stamps.
   *
   * @internal Test seam only: integration tests set a test key on their own instance.
   */
  stampSecret: string | undefined;

  /**
   * Stamps decided by the current frame, signed and sent once the frame is handled (`issueStamps`). Memory
   * only: a decision is never stored, and a stamp whose chat ended meanwhile is dropped.
   */
  private pendingStamps: StampJob[] = [];

  /** A missing or short stamp key is logged once per object, not for every stamp. */
  private stampSecretLogged = false;

  /** The last online total and when it was counted; reused for `onlineReuseMs`. */
  private lastOnline: OnlineResponse | null = null;

  /**
   * Earliest `queueExpiresAt` in memory (`earliestQueueExpiry`), kept in step with `this.matching` by
   * `apply`, so a frame skips the queue scan until a waiter is actually due.
   */
  private nextQueueExpiry: number | null = null;

  /** Block and report records (I-21) in this object's SQLite storage. */
  private readonly safety: SafetyStore;

  /**
   * Report storage and block limits (`LIMITS`); the per-session report rate is in `rateLimits` (I-20).
   *
   * @internal Test seam only, like `queueTimeoutMs`: integration tests shorten the report TTL or cap on
   * their own instance. Production code never assigns it.
   */
  safetyLimits: SafetyLimits = {
    reportTtlMs: LIMITS.reportTtlMs,
    reportMaxPerSession: LIMITS.reportMaxPerSession,
    reportMaxStored: LIMITS.reportMaxStored,
    blockMaxPerSession: LIMITS.blockMaxPerSession,
  };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.safety = new SafetyStore(ctx.storage.sql);
    // Answered by the runtime without waking a hibernated object (protocol §3 "Heartbeat").
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME));
    this.limitStore = new LimitStore(ctx.storage.sql, () => this.rateLimits);
    this.emergencyStop = isEmergencyStopOn(env);
    this.passportRunning = isPassportRunning(env);
    this.stampSecret = env.PASSPORT_STAMP_SECRET;
    this.restoreConnections();
    if (this.emergencyStop) this.stopAll();
  }

  /**
   * Emergency stop: end every open connection with `service_unavailable` / `4503` (protocol §9). All are
   * marked ended first, so no partner is told `chat.ended` and nothing can act on them any more.
   */
  private stopAll(): void {
    const open = this.ctx
      .getWebSockets()
      .filter((ws) => ws.readyState === WebSocket.OPEN && readSocket(ws).kind !== "ended");
    for (const ws of open) {
      try {
        markEnded(ws);
      } catch {
        // Closed below anyway; a non-OPEN socket is never restored or allowed to act.
      }
    }
    for (const ws of open) sendFatalAndClose(ws, "service_unavailable");
    this.matching = emptyMatchingState();
    this.nextQueueExpiry = null;
  }

  /**
   * Rebuild in-memory state from the sockets that survived hibernation (ADR-003), replacing whatever
   * is in memory. Runs on every construction: after a wake-up the sockets are still open and keep their
   * state; on a fresh start there are none. Ended and non-OPEN sockets are skipped (their connection is
   * over). An OPEN socket whose attachment is unreadable, or whose matching fields break their state's
   * invariants, cannot be trusted and is closed (4500): nothing can be attributed to it. The queue is
   * rebuilt in `waitingSince` order; a pair whose other side is missing, ended or inconsistent is ended
   * and its remaining side gets `chat.ended{partner_disconnected}` (protocol §4, ADR-004).
   *
   * Returns the attachments of the restored live connections.
   */
  restoreConnections(): ConnectionAttachment[] {
    const live: [WebSocket, ConnectionAttachment][] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const record = readSocket(ws);
      if (record.kind === "live") {
        live.push([ws, record.attachment]);
      } else if (record.kind === "invalid") {
        markEnded(ws);
        safeClose(ws, CloseCode.internalError, "internal_error");
      }
    }
    const result = restore(live);
    for (const ws of result.invalid) {
      markEnded(ws);
      safeClose(ws, CloseCode.internalError, "internal_error");
    }
    this.apply(result);
    return [...result.state.records.keys()].flatMap((ws) => readAttachment(ws) ?? []);
  }

  /**
   * `GET /api/online` (PRESENCE-01): the number of anonymous sessions with an open connection, and when
   * it was counted. Read from the connections already in memory (`this.matching.records`, kept current
   * at every connect, replacement, close, expiry and sweep, and rebuilt from `getWebSockets()` once when
   * the object wakes from hibernation): no timer and no extra storage. Only OPEN sockets count, and each
   * session once, so a socket whose close event has not run yet or a replaced one never adds to it. The
   * total is reused for `onlineReuseMs`. During an emergency stop nothing is counted (the Worker answers
   * 503 before asking).
   */
  async online(): Promise<OnlineResponse> {
    const now = Date.now();
    if (this.lastOnline !== null && now - this.lastOnline.at < this.onlineReuseMs) {
      return this.lastOnline;
    }
    const sessions = new Set<string>();
    if (!this.emergencyStop) {
      for (const [ws, record] of this.matching.records) {
        if (ws.readyState === WebSocket.OPEN) sessions.add(record.sessionId);
      }
    }
    this.lastOnline = { online: sessions.size, at: now };
    return this.lastOnline;
  }

  override async fetch(request: Request): Promise<Response> {
    const session = parseConnectRequest(request);
    if (!session) return Response.json({ error: "not_found" }, { status: 404 });
    if (this.emergencyStop) {
      this.stopAll();
      return rejectUpgrade("service_unavailable");
    }
    const response = this.acceptConnection(
      session.sessionId,
      session.expiresAt,
      this.passportRunning ? session.country : null,
    );
    await this.scheduleExpiryAlarm();
    return response;
  }

  /** Accept a socket for a session the Worker has verified (protocol §1 step 5, §7). */
  private acceptConnection(
    sessionId: string,
    sessionExpiresAt: number,
    country: CountryCode | null,
  ): Response {
    const now = Date.now();
    if (sessionExpiresAt <= now) return rejectUpgrade("session_invalid");

    // Connections per session (`connectRate`), counted on the session's limit state: from its live
    // connection if it has one (about to be replaced), else from storage. A rejected attempt writes
    // nothing, so attempts over the limit cost no storage.
    const previous = this.ctx.getWebSockets(sessionId);
    // Any old socket still carrying a live attachment counts, even if it is already CLOSING and its
    // close event has not run yet: otherwise its counters and cooldown would be lost (`endConnection`
    // does not save on replacement).
    const live = previous.flatMap((ws) => readAttachment(ws) ?? []);
    const stored = live.length === 0 ? this.limitStore.peek(sessionId, now) : null;
    const connect = admitConnect(
      live[0]?.limits ?? stored ?? emptyLimitState(),
      now,
      this.rateLimits,
    );
    if (connect.retryAfterMs > 0) {
      return rejectUpgrade("server_busy", { retryAfterMs: connect.retryAfterMs });
    }

    // Capacity is enforced here, where every socket is known. Counted from tags, without reading
    // attachments. CLOSING sockets are not counted (they are on their way out), and neither are the
    // session's own sockets: they are replaced below.
    const others = this.ctx
      .getWebSockets()
      .filter(
        (ws) => ws.readyState === WebSocket.OPEN && !this.ctx.getTags(ws).includes(sessionId),
      );
    if (others.length >= LIMITS.maxConnections) {
      return rejectUpgrade("server_busy", { retryAfterMs: LIMITS.serverBusyRetryAfterMs });
    }

    // One active connection per session, newest wins (protocol §7). Leaving the queue or a chat this
    // way starts the requeue cooldown like any other exit; the limit state moves to the new connection.
    let limits = connect.state;
    if (live.some(inQueueOrChat)) limits = recordQueueExit(limits, now);
    for (const old of previous) {
      this.endConnection(old, "replaced");
      sendFatalAndClose(old, "session_replaced");
    }
    if (stored !== null) this.limitStore.delete(sessionId);

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, [sessionId]);
    writeAttachment(
      server,
      newAttachment({ sessionId, expiresAt: sessionExpiresAt }, limits, country),
    );
    this.matching = addConnection(this.matching, server, sessionId);
    this.send(server, { v: PROTOCOL_VERSION, type: "session.ready", sessionExpiresAt });
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * The multiplexed expiry alarm (protocol §8): handles everything due now, then re-arms for the next
   * deadline. In order: (1) every live connection whose session expired is ended with `session_expired`
   * / `4401` whatever its state (a waiter leaves the queue, a chat ends with the partner's
   * `chat.ended{partner_disconnected}`, an `ENDED` side's last match is dropped with its record);
   * (2) connections memory still holds although their socket is no longer live are swept like a lost
   * connection, so no orphaned queue entry or half pair outlives a missed close event; (3) waiters past
   * `queueExpiresAt` get `queue.left{expired}` and return to `IDLE`; (4) blocks and reports past `expires_at`
   * are deleted (I-21). Idempotent: nothing is handled twice.
   */
  override async alarm(): Promise<void> {
    const now = Date.now();
    if (this.emergencyStop) this.stopAll();
    this.limitStore.purge(now);
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = this.liveAttachment(ws);
      if (attachment && attachment.sessionExpiresAt <= now) this.expire(ws);
    }
    this.sweepOrphans();
    this.expireQueue(now);
    this.pairOverdueWaiters(now);
    this.safety.purgeExpired(now);
    await this.scheduleExpiryAlarm(now);
  }

  /**
   * Arm the alarm for the earliest session expiry (live attachments, as `alarm` reads them), queue
   * expiry (memory, as `expireQueue` reads it) or block / report expiry (storage, as `purgeExpired` reads
   * it), or clear it if there is none. Writes only when the
   * deadline changed, so it is cheap to call after every transition.
   *
   * `afterRunAt` is set by `alarm` once it has handled everything due at that time. A deadline that is
   * still due then breaks an invariant (nothing due should be left); re-arming it in the past would fire
   * the alarm again at once and loop, so it is pushed back by `OVERDUE_RETRY_MS` and logged (category
   * only).
   */
  private async scheduleExpiryAlarm(afterRunAt?: number): Promise<void> {
    const sessionExpiries: number[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = this.liveAttachment(ws);
      if (attachment) sessionExpiries.push(attachment.sessionExpiresAt);
    }
    // Stored limit state is purged through the same alarm (`purge_at`, never past the session's expiry),
    // and so are blocks and reports (`expires_at`, I-21).
    const purgeAt = this.limitStore.earliestPurgeAt();
    if (purgeAt !== null) sessionExpiries.push(purgeAt);
    const safetyExpiry = this.safety.nextExpiry();
    if (safetyExpiry !== null) sessionExpiries.push(safetyExpiry);
    // The end of a waiter's display-language preference (MATCH-01): only future ones, since one that
    // has passed without a partner is handled by the next join.
    const preferenceEnd = nextPreferenceEnd(
      this.matching,
      afterRunAt ?? Date.now(),
      this.localePreferenceMs,
    );
    if (preferenceEnd !== null) sessionExpiries.push(preferenceEnd);
    let next = nextDeadline(sessionExpiries, this.matching);
    if (afterRunAt !== undefined && next !== null && next <= afterRunAt) {
      console.error(
        JSON.stringify({ event: "matching_invariant_violated", category: "deadline_overdue" }),
      );
      next = afterRunAt + OVERDUE_RETRY_MS;
    }
    // Skipping the write is safe inside `alarm` too: every remaining deadline is later than `afterRunAt`,
    // which is at or after the firing time (everything due was just handled, anything overdue was pushed
    // back above), so `next` can never equal the alarm being run and a needed re-arm is never skipped.
    const current = await this.ctx.storage.getAlarm();
    if (next === current) return;
    if (next === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(next);
    }
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const before = this.matching;
    const stored = this.safety.revision;
    if (this.emergencyStop) {
      this.stopAll();
      await this.scheduleExpiryAlarm();
      return;
    }
    try {
      this.receive(ws, message);
    } catch (err) {
      // Never log the frame: it may carry message text.
      console.error(JSON.stringify({ event: "ws_message_failed", category: errorCategory(err) }));
      this.send(ws, errorEvent("internal_error"));
    }
    await this.issueStamps();
    // A join adds a queue deadline; a cancel, match, end or expiry removes one; a stored block or report
    // adds its `expires_at`. Relaying changes nothing.
    if (this.matching !== before || this.safety.revision !== stored) {
      await this.scheduleExpiryAlarm();
    }
  }

  override async webSocketClose(ws: WebSocket, _code: number, _reason: string): Promise<void> {
    this.endConnection(ws, "closed");
    // Complete the closing handshake (a no-op when the runtime already replied).
    safeClose(ws, CloseCode.normal, "closed");
    await this.scheduleExpiryAlarm();
  }

  override async webSocketError(ws: WebSocket, err: unknown): Promise<void> {
    console.error(JSON.stringify({ event: "ws_error", category: errorCategory(err) }));
    this.endConnection(ws, "error");
    await this.scheduleExpiryAlarm();
  }

  private receive(ws: WebSocket, message: string | ArrayBuffer): void {
    // Frames from a connection that is over (replaced, expired, closing) are ignored.
    if (ws.readyState !== WebSocket.OPEN) return;
    const record = readSocket(ws);
    if (record.kind === "ended") return;
    if (record.kind === "invalid") {
      this.endConnection(ws, "invalid");
      safeClose(ws, CloseCode.internalError, "internal_error");
      return;
    }
    const { attachment } = record;
    const now = Date.now();
    if (attachment.sessionExpiresAt <= now) {
      this.expire(ws);
      return;
    }
    // Waiters past their deadline leave the queue before anything is decided, whether or not the alarm
    // has run yet: they are never matched, never counted toward `queue_full`, and a `queue.cancel`
    // crossing the timeout is answered `invalid_state` after `queue.left{expired}`.
    this.expireQueue(now);
    this.pairOverdueWaiters(now);

    // Frame budget (`frameRate`), before any decoding: a frame over it is dropped unread and counts as a
    // violation; only the first one per window is answered, so a flood gets one reply.
    const frame = this.updateLimits(ws, (limits) => admitFrame(limits, now, this.rateLimits));
    if (frame === null) return;
    if (frame.retryAfterMs > 0) {
      this.reject(ws, "rate_limited", { retryAfterMs: frame.retryAfterMs }, now, frame.firstOver);
      return;
    }

    // Size (on the raw frame, before JSON.parse), JSON, version and schema checks: shared codec.
    const decoded = decodeClientEvent(message);
    if (!decoded.ok) {
      const { code, ok: _ok, ...details } = decoded;
      if (isFatalErrorCode(code)) {
        this.endConnection(ws, "invalid");
        sendFatalAndClose(ws, code);
      } else {
        this.reject(ws, code, details, now);
      }
      return;
    }
    try {
      this.handleEvent(ws, attachment, decoded.event, now);
    } catch (err) {
      // Never log the event: it may carry message text. Echo `rejected` / the client id so the client
      // can settle the event (a `chat.send` would otherwise stay "sending").
      console.error(JSON.stringify({ event: "ws_message_failed", category: errorCategory(err) }));
      this.send(ws, errorEvent("internal_error", rejectionDetails(decoded.event)));
    }
  }

  private expire(ws: WebSocket): void {
    this.endConnection(ws, "expired");
    sendFatalAndClose(ws, "session_expired");
  }

  /**
   * Answer a rejected or malformed event (non-fatal `error`), with the session's limits applied: a
   * violation code counts toward `violationRate` — reaching it ends the connection with
   * `policy_violation` / `4008` instead of answering — and the reply itself is subject to
   * `errorReplyRate` (dropped beyond it). `reply: false` counts without answering.
   */
  private reject(
    ws: WebSocket,
    code: ProtocolErrorCode,
    details: ErrorDetails,
    now: number,
    reply = true,
  ): void {
    const violation = VIOLATIONS.has(code);
    const result = this.updateLimits(ws, (limits) => {
      const counted = violation
        ? recordViolation(limits, now, this.rateLimits)
        : { state: limits, exceeded: false };
      if (counted.exceeded || !reply) return { ...counted, send: false };
      return { ...admitErrorReply(counted.state, now, this.rateLimits), exceeded: false };
    });
    if (result === null) return;
    if (result.exceeded) {
      this.endConnection(ws, "violation");
      sendFatalAndClose(ws, "policy_violation");
    } else if (result.send) {
      this.send(ws, errorEvent(code, details));
    }
  }

  /**
   * Apply `step` to `ws`'s limit state and write it back to the attachment before anything else happens
   * (like `apply`, so a hibernation right after restores exactly what was counted). Returns the step's
   * result, or `null` if the socket is not a live connection or its attachment cannot be written — the
   * connection is then ended (`4500`), as `apply` does for a broken attachment.
   */
  private updateLimits<T extends { state: SessionLimitState }>(
    ws: WebSocket,
    step: (limits: SessionLimitState) => T,
  ): T | null {
    const attachment = this.liveAttachment(ws);
    if (attachment === null) return null;
    const result = step(attachment.limits);
    try {
      writeAttachment(ws, { ...attachment, limits: result.state });
    } catch {
      console.error(
        JSON.stringify({
          event: "matching_invariant_violated",
          category: "attachment_write_failed",
        }),
      );
      this.dropConnection(ws);
      safeClose(ws, CloseCode.internalError, "internal_error");
      return null;
    }
    return result;
  }

  /**
   * Return every waiter past `queueExpiresAt` to `IDLE` with `queue.left{expired}` (protocol §5). Skips
   * the scan while no waiter is due (`nextQueueExpiry`).
   */
  private expireQueue(now: number): void {
    if (this.nextQueueExpiry === null || this.nextQueueExpiry > now) return;
    // A queue expiry leaves the queue: `apply` starts each expired session's requeue cooldown.
    const result = expireWaiters(this.matching, now);
    if (result) this.apply(result, now);
  }

  /**
   * Pair waiters whose display-language preference has ended with anyone eligible (MATCH-01,
   * `pairOverdue`). Runs with the alarm armed for the next preference end, and before every event, so a
   * late alarm never keeps two waiters apart longer than needed.
   */
  private pairOverdueWaiters(now: number): void {
    if (this.matching.queue.length < 2) return;
    const result = pairOverdue(this.matching, now, (ws) => this.joinContext(ws, now));
    if (result) this.apply(result, now);
  }

  /**
   * End every connection the matching state still holds although its socket is no longer live (not
   * OPEN, marked ended, or unreadable), exactly like a lost connection: it leaves the queue, or its chat
   * ends and the partner gets `chat.ended{partner_disconnected}`. Normally the close event has done this
   * already; the sweep keeps a missed or failed one from leaving an orphaned queue entry or half pair.
   */
  private sweepOrphans(): void {
    for (const ws of [...this.matching.records.keys()]) {
      if (this.liveAttachment(ws) !== null) continue;
      if (ws.readyState === WebSocket.OPEN) {
        // Memory and attachment disagree on an open socket: it cannot be trusted any more.
        console.error(
          JSON.stringify({ event: "matching_invariant_violated", category: "orphan_swept" }),
        );
        this.dropConnection(ws);
        safeClose(ws, CloseCode.internalError, "internal_error");
      } else {
        this.dropConnection(ws);
      }
    }
  }

  /**
   * Dispatch a decoded event (protocol §5), authorizing in the protocol's fixed order: match-scoped
   * events against the target match (`stale_match`), then queue events against the state
   * (`invalid_state`), then limits (`rate_limited`, `queue_full`). Every error answer goes through
   * `reject` (violations, reply cap).
   */
  private handleEvent(
    ws: WebSocket,
    attachment: ConnectionAttachment,
    event: ClientEvent,
    now: number,
  ): void {
    switch (event.type) {
      case "ping":
        // A ping that is not byte-identical to PING_FRAME reaches the object; answer it ourselves.
        safeSend(ws, PONG_FRAME);
        return;
      case "queue.join": {
        const result = join(
          this.matching,
          ws,
          this.joinContext(ws, now),
          event.profile,
          event.locale ?? null,
        );
        this.transition(ws, event.type, result, now);
        // The Passport flags apply from this join until the next one (consent is per join, PASS-02).
        if (result.ok) this.setPassportFlags(ws, event.passport);
        return;
      }
      case "queue.cancel":
        this.transition(ws, event.type, cancel(this.matching, ws), now);
        return;
      case "chat.send":
      case "chat.typing":
      case "chat.leave":
      case "chat.block":
      case "chat.report":
      case "chat.react": {
        const details = rejectionDetails(event);
        // Rule 1: the target is the current match, or for block / report in ENDED the last one.
        const record = this.matching.records.get(ws);
        const target =
          record?.state === "MATCHED"
            ? record.matchId
            : record?.state === "ENDED" &&
                (event.type === "chat.block" || event.type === "chat.report")
              ? record.lastMatchId
              : null;
        if (target === null || event.matchId !== target) {
          this.reject(ws, "stale_match", details, now);
          return;
        }
        if (event.type === "chat.send") {
          // Rule 3, after the match check: `messageRate` per session. Only relayed messages count.
          const limits = this.liveAttachment(ws)?.limits ?? emptyLimitState();
          const retryAfterMs = sendRetryAfterMs(limits, now, this.rateLimits);
          if (retryAfterMs > 0) {
            this.reject(ws, "rate_limited", { ...details, retryAfterMs }, now);
            return;
          }
          // A partner whose connection broke ends the chat first (sender: `chat.ended`), so the send
          // below is answered like any `chat.send` crossing `chat.ended`: `stale_match`.
          this.endBrokenPartner(ws);
          const result = relay(this.matching, ws, event, {
            now,
            isAvailable: (key) => this.liveAttachment(key) !== null,
          });
          if (!result.ok) {
            this.reject(ws, result.code, details, now);
            return;
          }
          // Counted (and written) before the message goes out.
          if (this.updateLimits(ws, (l) => ({ state: recordSend(l, now, this.rateLimits) }))) {
            for (const { to, event: out } of result.send) this.send(to, out);
            this.decideStamps(ws, event.matchId, now);
          }
          return;
        }
        if (event.type === "chat.react") {
          // Like `chat.send`: rule 3 after the match check, with one limit for every reaction kind
          // (`reactionRate` + `reactionMinIntervalMs`). Only relayed reactions count; nothing is stored
          // but their times in the session's limit state (never the kind, never an id).
          const limits = this.liveAttachment(ws)?.limits ?? emptyLimitState();
          const retryAfterMs = reactionRetryAfterMs(limits, now, this.rateLimits);
          if (retryAfterMs > 0) {
            this.reject(ws, "rate_limited", { ...details, retryAfterMs }, now);
            return;
          }
          this.endBrokenPartner(ws);
          const result = relayReaction(this.matching, ws, event, {
            now,
            isAvailable: (key) => this.liveAttachment(key) !== null,
            newReactionId,
          });
          if (!result.ok) {
            this.reject(ws, result.code, details, now);
            return;
          }
          // Counted (and written) before the reaction goes out.
          if (this.updateLimits(ws, (l) => ({ state: recordReaction(l, now, this.rateLimits) }))) {
            for (const { to, event: out } of result.send) this.send(to, out);
          }
          return;
        }
        if (event.type === "chat.leave") {
          // Both sides leave the chat: `apply` starts both sessions' requeue cooldown.
          const result = leave(this.matching, ws, event.matchId);
          if (result.ok) {
            this.apply(result, now);
          } else {
            this.reject(ws, result.code, details, now);
          }
          return;
        }
        if (event.type === "chat.typing") {
          // As for `chat.send`: a broken partner ends the chat first, so the event becomes stale.
          this.endBrokenPartner(ws);
          const result = relayTyping(this.matching, ws, event, {
            now,
            isAvailable: (key) => this.liveAttachment(key) !== null,
            minIntervalMs: LIMITS.typingMinIntervalMs - LIMITS.typingIntervalToleranceMs,
            last: this.typingForwarded.get(ws),
          });
          if (result.kind === "forward") {
            this.typingForwarded.set(ws, result.forwarded);
            this.send(result.to, result.event);
          } else if (result.kind === "stale_match") {
            this.reject(ws, "stale_match", details, now);
          }
          // Dropped (throttled, or the partner is going away): silently, per protocol §5.
          return;
        }
        // Block / report: the partner of the target match, from server state only (never from the client).
        const partnerSessionId =
          record?.state === "MATCHED" ? record.partnerSessionId : record?.lastPartnerSessionId;
        if (!partnerSessionId) throw new Error("target match without partner");
        if (event.type === "chat.block") {
          // Stored before anything changes: if the write fails, the event is answered `internal_error`
          // and the chat goes on untouched. Ending the chat starts both sides' requeue cooldown (`apply`).
          this.safety.addBlock(
            attachment.sessionId,
            partnerSessionId,
            attachment.sessionExpiresAt,
            now,
            this.safetyLimits.blockMaxPerSession,
          );
          const ended = endChat(this.matching, ws, { self: "blocked", partner: "partner_left" });
          if (ended) this.apply(ended, now);
          this.send(ws, { v: PROTOCOL_VERSION, type: "chat.blocked", matchId: event.matchId });
          return;
        }
        // Report, in order: a repeat for the same match is acked and changes nothing; then the session's
        // `reportRate` (rule 3). Storage is bounded by replacing older reports, never by refusing.
        const reported = {
          v: PROTOCOL_VERSION,
          type: "chat.reported",
          matchId: event.matchId,
        } as const;
        if (this.safety.hasReport(attachment.sessionId, event.matchId)) {
          this.send(ws, reported);
          return;
        }
        const limits = this.liveAttachment(ws)?.limits ?? emptyLimitState();
        const retryAfterMs = reportRetryAfterMs(limits, now, this.rateLimits);
        if (retryAfterMs > 0) {
          this.reject(ws, "rate_limited", { ...details, retryAfterMs }, now);
          return;
        }
        const stored = this.safety.fileReport(
          {
            reporterSessionId: attachment.sessionId,
            reportedSessionId: partnerSessionId,
            matchId: event.matchId,
            reason: event.reason,
            now,
          },
          this.safetyLimits,
        );
        if (stored.evictedGlobally > 0) {
          // The store is at its total bound and older reports were replaced: the operator must notice.
          // Category only, no ids.
          console.error(JSON.stringify({ event: "report_evicted", category: "store_full" }));
        }
        // Counted (and written) before the ack goes out, like `chat.send`.
        if (this.updateLimits(ws, (l) => ({ state: recordReport(l, now, this.rateLimits) }))) {
          this.send(ws, reported);
        }
        return;
      }
    }
  }

  /** Inputs of `queue.join`. Everything a transition calls must be synchronous (class invariant). */
  private joinContext(ws: WebSocket, now: number): JoinContext<WebSocket> {
    const live = this.liveAttachment(ws);
    const limits = live?.limits ?? emptyLimitState();
    const joiner = live?.sessionId ?? null;
    return {
      now,
      queueTimeoutMs: this.queueTimeoutMs,
      queueMaxLength: LIMITS.queueMaxLength,
      queueFullRetryAfterMs: LIMITS.queueFullRetryAfterMs,
      opensInMs: opensInMs(this.openingHours, now),
      localePreferenceMs: this.localePreferenceMs,
      randomIndex: secureRandomIndex,
      newMatchId,
      // Blocks (I-21) keep both sides apart, whoever blocked whom.
      isExcluded:
        joiner === null
          ? () => false
          : blockExclusion(joiner, this.safety.excludedPeers(joiner, now)),
      // Requeue cooldown (protocol §8): from the session's limit state, which survives reconnects.
      requeueCooldownMs: (_sessionId, at) => requeueRetryAfterMs(limits, at, this.rateLimits),
      // A waiter whose socket is closing (its webSocketClose has not run yet) must not be matched.
      isAvailable: (ws) => this.liveAttachment(ws) !== null,
    };
  }

  /** Apply an accepted transition, or answer the rejected event with its error (state unchanged). */
  private transition(
    ws: WebSocket,
    rejected: "queue.join" | "queue.cancel",
    result: Transition<WebSocket>,
    now: number,
  ): void {
    if (result.ok) {
      this.apply(result, now);
    } else if (result.code === "invalid_state") {
      this.reject(ws, result.code, { rejected }, now);
    } else {
      this.reject(ws, result.code, { rejected, retryAfterMs: result.retryAfterMs }, now);
    }
  }

  /**
   * Commit a matching transition: write the attachment of every changed socket, adopt the new state,
   * then send the events. Synchronous by design (see the class comment); attachments are written before
   * anything is sent, so a hibernation right after this call restores exactly what the clients were told.
   *
   * A changed socket whose attachment cannot be read or written cannot carry the new state, so memory
   * and its attachment would disagree. It gets none of the transition's events and is ended right after
   * the commit (close `4500`, partner `chat.ended{partner_disconnected}` if it is still in a chat). No
   * failure can therefore leave a live socket half-committed: every OPEN socket's attachment matches
   * memory, and an ended one is no longer OPEN, so a restore never rebuilds what memory already ended.
   *
   * A connection that leaves `WAITING` or `MATCHED` for `IDLE` / `ENDED` here (cancel, queue timeout,
   * chat end on either side) starts its session's requeue cooldown at `now`, in the same write.
   */
  private apply(result: Applied<WebSocket>, now: number = Date.now()): void {
    const broken = new Map<WebSocket, "attachment_unreadable" | "attachment_write_failed">();
    for (const ws of result.changed) {
      const record = result.state.records.get(ws);
      if (!record) continue;
      const attachment = readAttachment(ws);
      if (!attachment) {
        broken.set(ws, "attachment_unreadable");
        continue;
      }
      // The state before this transition is the attachment's (memory is empty during a restore).
      const left = inQueueOrChat(attachment) && !inQueueOrChat(record);
      const limits = left ? recordQueueExit(attachment.limits, now) : attachment.limits;
      try {
        // The Passport state is never a matching field: a record restored from an attachment still carries
        // the one it was restored with, which a later relay may have changed since.
        writeAttachment(ws, { ...attachment, ...record, limits, passport: attachment.passport });
      } catch {
        broken.set(ws, "attachment_write_failed");
      }
    }
    this.matching = result.state;
    this.nextQueueExpiry = earliestQueueExpiry(result.state);
    for (const { to, event } of result.send) {
      if (!broken.has(to)) this.send(to, event);
    }
    for (const [ws, category] of broken) {
      console.error(JSON.stringify({ event: "matching_invariant_violated", category }));
      this.dropConnection(ws);
      safeClose(ws, CloseCode.internalError, "internal_error");
    }
  }

  /**
   * A connection is over (ADR-004): remove it from the queue, or end its chat (the partner gets
   * `chat.ended{partner_disconnected}` and keeps this match as its last one for block / report), then
   * mark its socket ended so nothing acts on it again. Cleanup acts per socket, never by `sessionId`:
   * a newer connection of the same session may already be live. A no-op for sockets already ended (a
   * replaced or expired socket reports `webSocketClose` later). Must never log identifiers or content.
   *
   * The session's limit state is saved for its next connection (`LimitStore`), with the requeue cooldown
   * started if it was waiting or chatting — except on replacement (`acceptConnection` hands the state to
   * the new connection directly) and on session expiry (the session cannot connect again).
   */
  private endConnection(ws: WebSocket, cause: ConnectionEndCause): void {
    const record = readSocket(ws);
    if (record.kind === "ended") return;
    if (record.kind === "live" && cause !== "replaced" && cause !== "expired") {
      const { attachment } = record;
      const now = Date.now();
      const limits = inQueueOrChat(attachment)
        ? recordQueueExit(attachment.limits, now)
        : attachment.limits;
      try {
        this.limitStore.save(attachment.sessionId, limits, attachment.sessionExpiresAt, now);
      } catch (err) {
        // Losing the saved counters must not keep the connection from ending.
        console.error(JSON.stringify({ event: "limit_save_failed", category: errorCategory(err) }));
      }
    }
    this.dropConnection(ws);
  }

  /** Remove `ws` from the matching state (ending its chat) and mark its socket ended. */
  private dropConnection(ws: WebSocket): void {
    // The partner of a chat ended here leaves `MATCHED`: `apply` starts its requeue cooldown.
    this.apply(removeConnection(this.matching, ws));
    try {
      markEnded(ws);
    } catch {
      // The attachment cannot be written: the caller closes the socket, and non-OPEN sockets are
      // never restored or allowed to act.
    }
  }

  /**
   * End `ws`'s partner if its socket is still OPEN but is not a live connection — its attachment is
   * unreadable, or it is marked ended while memory still pairs it (neither should happen: `apply` and
   * `dropConnection` keep the two in step). Such a connection cannot be trusted and is closed with
   * `4500`, which ends the chat (`ws` gets `chat.ended{partner_disconnected}` exactly once). Without
   * this, the sender would stay `MATCHED` and every send would be refused until the partner acted.
   * A partner that is not OPEN is left to its pending close event.
   */
  private endBrokenPartner(ws: WebSocket): void {
    const partner = partnerOf(this.matching, ws);
    if (partner === undefined || partner.readyState !== WebSocket.OPEN) return;
    const kind = readSocket(partner).kind;
    if (kind === "live") return;
    const category = kind === "invalid" ? "attachment_unreadable" : "ended_socket_still_matched";
    console.error(JSON.stringify({ event: "matching_invariant_violated", category }));
    this.dropConnection(partner);
    safeClose(partner, CloseCode.internalError, "internal_error");
  }

  /**
   * Keep the Passport flags of an accepted `queue.join` (PASS-02). Both default to `false`; while Passport
   * does not run they are stored as `false`. Written only when they change.
   */
  private setPassportFlags(ws: WebSocket, flags: PassportFlags | undefined): void {
    const attachment = this.liveAttachment(ws);
    if (!attachment) return;
    const collect = this.passportRunning && flags?.collect === true;
    const share = this.passportRunning && flags?.shareCountry === true;
    if (attachment.passport.collect === collect && attachment.passport.share === share) return;
    this.writePassport(ws, attachment, { ...attachment.passport, collect, share });
  }

  /**
   * After `ws`'s `chat.send` in `matchId` was relayed: once both sides have had a message relayed in this
   * match, decide its stamps, once (docs/pop-passport-plan.md §4). A side gets a stamp when it collects and
   * its partner shares a valid connection country. Synchronous like every transition; the stamps are signed
   * and sent after the frame (`issueStamps`).
   *
   * Skipped entirely when no stamp is possible in this match (the flags and countries do not change during
   * a chat), so chats without Passport write nothing extra. Otherwise each side's attachment is written at
   * most twice per match (`sentIn`, `decidedIn`). No storage write, no alarm, no D1.
   */
  private decideStamps(ws: WebSocket, matchId: string, now: number): void {
    if (!this.passportRunning) return;
    const partner = partnerOf(this.matching, ws);
    if (partner === undefined) return;
    const self = this.liveAttachment(ws);
    const other = this.liveAttachment(partner);
    if (!self || !other || self.matchId !== matchId || other.matchId !== matchId) return;
    const earns = (collector: ConnectionAttachment, sharer: ConnectionAttachment) =>
      collector.passport.collect && sharer.passport.share && sharer.passport.country !== null;
    if (!earns(self, other) && !earns(other, self)) return;
    if (self.passport.decidedIn === matchId || other.passport.decidedIn === matchId) return;

    if (other.passport.sentIn !== matchId) {
      // The partner has not sent yet: remember this side did, and decide on the partner's first send.
      if (self.passport.sentIn !== matchId) {
        this.writePassport(ws, self, { ...self.passport, sentIn: matchId });
      }
      return;
    }
    const decided = (a: ConnectionAttachment) => ({
      ...a.passport,
      sentIn: matchId,
      decidedIn: matchId,
    });
    if (!this.writePassport(ws, self, decided(self))) return;
    if (!this.writePassport(partner, other, decided(other))) return;
    for (const [to, collector, sharer] of [
      [ws, self, other],
      [partner, other, self],
    ] as const) {
      if (earns(collector, sharer) && sharer.passport.country !== null) {
        this.pendingStamps.push({ to, matchId, country: sharer.passport.country, at: now });
      }
    }
  }

  /** Write `ws`'s Passport state. `false` if the attachment could not be written (nothing is issued then). */
  private writePassport(
    ws: WebSocket,
    attachment: ConnectionAttachment,
    passport: ConnectionAttachment["passport"],
  ): boolean {
    try {
      writeAttachment(ws, { ...attachment, passport });
      return true;
    } catch (err) {
      console.error(
        JSON.stringify({ event: "passport_write_failed", category: errorCategory(err) }),
      );
      return false;
    }
  }

  /**
   * Sign and send the stamps decided by the last frame. Signing is asynchronous, so a chat may end
   * meanwhile: a stamp is sent only if its receiver is still live and in the same match (never after
   * `chat.ended`). A missing stamp key issues nothing and is logged once (category only); chat goes on.
   */
  private async issueStamps(): Promise<void> {
    const jobs = this.pendingStamps.splice(0);
    for (const job of jobs) {
      let stamp: string;
      try {
        stamp = await signStamp(this.stampSecret, job.country, job.at);
      } catch (err) {
        if (err instanceof StampSecretError) {
          if (!this.stampSecretLogged) {
            this.stampSecretLogged = true;
            console.error(
              JSON.stringify({
                event: "passport_stamp_failed",
                category: "stamp_secret_misconfigured",
              }),
            );
          }
          return;
        }
        console.error(
          JSON.stringify({ event: "passport_stamp_failed", category: errorCategory(err) }),
        );
        continue;
      }
      const record = this.matching.records.get(job.to);
      if (record?.state !== "MATCHED" || record.matchId !== job.matchId) continue;
      if (!this.liveAttachment(job.to)) continue;
      this.send(job.to, {
        v: PROTOCOL_VERSION,
        type: "passport.stamp",
        matchId: job.matchId,
        stamp,
      });
    }
  }

  /** The attachment of a live connection: OPEN socket, not ended, readable. */
  private liveAttachment(ws: WebSocket): ConnectionAttachment | null {
    if (ws.readyState !== WebSocket.OPEN) return null;
    const record = readSocket(ws);
    return record.kind === "live" ? record.attachment : null;
  }

  private send(ws: WebSocket, event: ServerEvent): void {
    safeSend(ws, encodeEvent(event));
  }
}

/** A stamp decided for `to` (the collecting side) in `matchId`: the partner's country, nothing else. */
interface StampJob {
  readonly to: WebSocket;
  readonly matchId: string;
  readonly country: CountryCode;
  readonly at: number;
}

/**
 * The exclusion for one `queue.join`: `joiner`'s blocked / blocking peers, read once per join. The engine
 * only asks about pairs that include the joiner (in both orders).
 */
function blockExclusion(joiner: string, peers: ReadonlySet<string>): PairExclusion {
  return (a, b) => (a === joiner && peers.has(b)) || (b === joiner && peers.has(a));
}

/** Milliseconds until the service opens, `0` while it is open (HOURS-01). */
function opensInMs(hours: OpeningHours, now: number): number {
  const status = openingStatus(hours, now);
  return status.open ? 0 : status.opensAt - now;
}

/** Whether a connection in this state is in the queue or a chat (leaving it starts the cooldown). */
function inQueueOrChat(record: { readonly state: string } | undefined): boolean {
  return record?.state === "WAITING" || record?.state === "MATCHED";
}

/** `rejected` (and the client id of a `chat.send` / `chat.react`) for an `error` answering `event`. */
function rejectionDetails(event: ClientEvent): ErrorDetails {
  if (event.type === "chat.send") return { rejected: event.type, clientMsgId: event.clientMsgId };
  if (event.type === "chat.react") {
    return { rejected: event.type, clientReactionId: event.clientReactionId };
  }
  return { rejected: event.type };
}
