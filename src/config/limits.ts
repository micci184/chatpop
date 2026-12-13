import { z } from "zod";
import { describeIssues } from "./validation";

const MINUTE = 60_000;

/** Frames besides messages and typing a client may send in one frameRate window (join, cancel, leave, block, report…). */
const FRAME_RATE_SLACK = 4;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A finite integer in `[min, max]`; `Infinity`, `NaN` and fractions are rejected by `z.int()`. */
const int = (min: number, max: number) => z.int().min(min).max(max);

/** `count` events per `windowMs`; never unlimited, never a window so long that it stops mattering. */
const rate = (maxCount: number) =>
  z.strictObject({ count: int(1, maxCount), windowMs: int(1_000, HOUR) });

/**
 * Accepted range of every limit. Lower bounds stop values that would break the service or turn a
 * protection off (0 rates, sub-second windows, a frame too small for a message); upper bounds stop
 * "practically unlimited" values. Cross-field rules follow in `superRefine`.
 */
export const LimitsSchema = z
  .strictObject({
    messageMaxCodePoints: int(1, 2_000),
    messageMaxLineBreaks: int(0, 200),
    frameMaxBytes: int(1_024, 64 * 1_024),
    messageRate: rate(100),
    /** At least 1 s: 0 would turn the requeue protection off. */
    requeueCooldownMs: int(1_000, MINUTE),
    frameRate: rate(1_000),
    errorReplyRate: rate(100),
    violationRate: rate(1_000),
    connectRate: rate(100),
    queueTimeoutMs: int(10_000, HOUR),
    /** At least 30 s: a shorter chat is no chat at all. */
    chatDurationMs: int(30_000, HOUR),
    /** 0 turns the display-language preference off (pure random); never longer than the queue. */
    matchLocalePreferenceMs: int(0, HOUR),
    sessionTtlMs: int(MINUTE, 7 * 24 * HOUR),
    /** A Durable Object accepts at most 32,768 WebSockets. */
    maxConnections: int(2, 32_768),
    serverBusyRetryAfterMs: int(1_000, 10 * MINUTE),
    queueMaxLength: int(1, 32_768),
    queueFullRetryAfterMs: int(1_000, 10 * MINUTE),
    typingTtlMs: int(1_000, MINUTE),
    typingMinIntervalMs: int(250, 30_000),
    typingIntervalToleranceMs: int(0, 10_000),
    pingIntervalMs: int(5_000, 2 * MINUTE),
    pongTimeoutMs: int(1_000, MINUTE),
    /** Turnstile tokens are up to 2,048 characters; a smaller cap would reject real tokens. */
    turnstileTokenMaxLength: int(2_048, 8_192),
    /** Reports per session and window: never 0 (no reporting) or unlimited; windows up to a day. */
    reportRate: z.strictObject({ count: int(1, 100), windowMs: int(MINUTE, DAY) }),
    /** Reports are kept at least a day (time to review them) and never indefinitely. */
    reportTtlMs: int(DAY, 180 * DAY),
    /** Every session can keep at least one report; the per-session cap stays bounded. */
    reportMaxPerSession: int(1, 1_000),
    /** Total stored reports: at least one, bounded so storage cannot grow without limit. */
    reportMaxStored: int(1, 1_000_000),
    /** Blocks a session keeps: at least one (or blocking does nothing), bounded. */
    blockMaxPerSession: int(1, 10_000),
    /** POP reactions per session (all kinds together): never 0 or unlimited; windows 1 s – 1 min. */
    reactionRate: z.strictObject({ count: int(1, 30), windowMs: int(1_000, MINUTE) }),
    /** Minimum gap between two accepted reactions of a session: at least 100 ms, at most 10 s. */
    reactionMinIntervalMs: int(100, 10_000),
    /** Network jitter allowed on that gap; must leave a positive interval. */
    reactionIntervalToleranceMs: int(0, 10_000),
    /** Reaction animations on screen at once (sent + received); extra ones are dropped. */
    reactionMaxConcurrent: int(1, 10),
    /** Length of one reaction animation: long enough to see, short enough not to pile up. */
    reactionAnimationMs: int(600, 3_000),
  })
  .superRefine((l, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    // A `chat.send` / `chat.message` frame of the longest message (≤ 4 UTF-8 bytes per code point)
    // plus its JSON envelope must fit in one frame, or valid messages would be rejected.
    if (l.frameMaxBytes < l.messageMaxCodePoints * 4 + 256) {
      issue("frameMaxBytes", "too small for a message of messageMaxCodePoints code points");
    }
    if (l.messageMaxLineBreaks >= l.messageMaxCodePoints) {
      issue("messageMaxLineBreaks", "must be smaller than messageMaxCodePoints");
    }
    if (l.typingIntervalToleranceMs >= l.typingMinIntervalMs) {
      issue("typingIntervalToleranceMs", "must be smaller than typingMinIntervalMs");
    }
    if (l.typingTtlMs <= l.typingMinIntervalMs) {
      issue("typingTtlMs", "must be longer than typingMinIntervalMs, or the indicator flickers");
    }
    if (l.pongTimeoutMs >= l.pingIntervalMs) {
      issue("pongTimeoutMs", "must be shorter than pingIntervalMs");
    }
    if (l.matchLocalePreferenceMs >= l.queueTimeoutMs) {
      issue("matchLocalePreferenceMs", "must be shorter than queueTimeoutMs");
    }
    if (l.chatDurationMs >= l.sessionTtlMs) {
      issue("chatDurationMs", "must be shorter than sessionTtlMs");
    }
    if (l.queueTimeoutMs >= l.sessionTtlMs) {
      issue("queueTimeoutMs", "must be shorter than sessionTtlMs");
    }
    if (l.queueMaxLength > l.maxConnections) {
      issue("queueMaxLength", "cannot exceed maxConnections");
    }
    if (l.reportMaxPerSession > l.reportMaxStored) {
      issue("reportMaxPerSession", "cannot exceed reportMaxStored");
    }
    if (l.reactionIntervalToleranceMs >= l.reactionMinIntervalMs) {
      issue("reactionIntervalToleranceMs", "must be smaller than reactionMinIntervalMs");
    }
    if (l.reactionMinIntervalMs * l.reactionRate.count > l.reactionRate.windowMs) {
      issue(
        "reactionMinIntervalMs",
        "times reactionRate.count must fit in reactionRate.windowMs, or the count never applies",
      );
    }
    // A well-behaved client must never hit the frame limit (going over it counts as a violation and
    // ends in 4008): in any frameRate window it may send messageRate's worst-case burst, a typing
    // update every typingMinIntervalMs, reactionRate's burst, and a few queue / leave / safety events.
    const window = l.frameRate.windowMs;
    const maxMessages = l.messageRate.count * Math.ceil(window / l.messageRate.windowMs);
    const maxTyping = Math.ceil(window / l.typingMinIntervalMs) + 1;
    const maxReactions = l.reactionRate.count * Math.ceil(window / l.reactionRate.windowMs);
    const needed = maxMessages + maxTyping + maxReactions + FRAME_RATE_SLACK;
    if (l.frameRate.count < needed) {
      issue(
        "frameRate",
        `count ${l.frameRate.count} per ${window} ms is below what a normal client may send ` +
          `(${maxMessages} messages + ${maxTyping} typing + ${maxReactions} reactions + ` +
          `${FRAME_RATE_SLACK} other = ${needed})`,
      );
    }
  });

export type LimitsInput = z.input<typeof LimitsSchema>;

/**
 * Validates a limits object and returns it unchanged (keeping its literal types), or throws.
 * Exported so tests and forks can check an alternative set before using it.
 */
export function defineLimits<const T extends LimitsInput>(limits: T): T {
  const result = LimitsSchema.safeParse(limits);
  if (!result.success) {
    throw new Error(`Invalid LIMITS (src/config/limits.ts): ${describeIssues(result.error)}`);
  }
  return limits;
}

/**
 * Single source of truth for the service's numeric limits.
 *
 * Shared by the client (pre-validation, UI hints) and the Worker / Durable Object
 * (enforcement). The values were validated and confirmed for the initial release in I-24;
 * the rationale for each is in docs/operations.md §3. Enforcement lives in I-20. Change values
 * here only — never hard-code them elsewhere.
 *
 * This module must stay runtime-agnostic (no DOM or Workers-only APIs) because it
 * is compiled into both the SPA and the Worker.
 *
 * Every value is checked against `LimitsSchema` when the module loads (I-25): a missing,
 * non-integer, unlimited (`Infinity`) or extreme value, or an inconsistent combination, throws, so a
 * misconfigured instance fails at build / start-up instead of running without protection.
 * The bounds and why they exist: docs/customization.md.
 */
export const LIMITS = defineLimits({
  /** Maximum chat message length in Unicode code points (plan §7). */
  messageMaxCodePoints: 500,
  /** Maximum number of line breaks (LF) in one message, against vertical flooding. */
  messageMaxLineBreaks: 20,
  /** Maximum size of one WebSocket frame in UTF-8 bytes, checked after receipt (plan §7). */
  frameMaxBytes: 8 * 1024,
  /** `chat.send` rate limit per session (keyed by sessionId, not by connection): at most `count` relayed messages per sliding `windowMs` (plan §7). */
  messageRate: { count: 10, windowMs: 10_000 },
  /**
   * Minimum delay between leaving a queue/chat and the next `queue.join`, per session (plan §7).
   * Leaving is any exit from `WAITING` or `MATCHED`: cancel, queue timeout, chat end (either side,
   * any reason) or a lost connection.
   */
  requeueCooldownMs: 3_000,
  /**
   * Frames per session that reach the Coordinator (everything except the auto-responded ping): at most
   * `count` per fixed `windowMs`. Frames over it are dropped undecoded; only the first one per window
   * is answered (`rate_limited`). Well above what the client sends (messages + typing) (I-20).
   */
  frameRate: { count: 40, windowMs: 10_000 },
  /**
   * Non-fatal `error` replies per session: at most `count` per fixed `windowMs`; further errors in the
   * window are not sent, so rejected events cannot be used to flood replies (I-20).
   */
  errorReplyRate: { count: 10, windowMs: 10_000 },
  /**
   * Protocol violations per session (malformed or rejected events, frames over `frameRate`) tolerated
   * per fixed `windowMs`; reaching `count` ends the connection with `policy_violation` / `4008`
   * (I-20).
   */
  violationRate: { count: 30, windowMs: 60_000 },
  /**
   * Accepted WebSocket connections per session: at most `count` per fixed `windowMs`; more attempts get
   * `server_busy` + `retryAfterMs` (close `4429`) (I-20).
   */
  connectRate: { count: 10, windowMs: 60_000 },
  /** How long a session may stay in the waiting queue before `queue.left{reason:"expired"}` (plan §7). */
  queueTimeoutMs: 5 * 60_000,
  /**
   * Length of a chat from `match.found` (TIMER-02, docs/protocol.md §11): the server ends it with
   * `chat.ended{reason:"expired"}` at `endsAt`, whatever the clients' clocks say.
   */
  chatDurationMs: 5 * 60_000,
  /**
   * Display-language preference window (MATCH-01): a joiner is paired with a waiter of the same display
   * language when one waits, but anyone who has waited this long is paired first, whatever the language,
   * so the preference never delays a waiter by more than this.
   */
  matchLocalePreferenceMs: 10_000,
  /** Anonymous session lifetime (plan §7). */
  sessionTtlMs: 24 * 60 * 60_000,
  /** Maximum concurrent WebSocket connections on the Coordinator DO (plan §7; Cloudflare-side measurement before raising it: I-35). */
  maxConnections: 100,
  /** `retryAfterMs` sent with `server_busy` when `maxConnections` is reached (I-20). */
  serverBusyRetryAfterMs: 10_000,
  /** Maximum number of sessions waiting at once; more `queue.join`s get `queue_full`. */
  queueMaxLength: 100,
  /** `retryAfterMs` sent with `queue_full` (I-20). */
  queueFullRetryAfterMs: 10_000,
  /** A received `typing: true` expires on the receiver after this long without a refresh (I-11). */
  typingTtlMs: 5_000,
  /** A client sends `chat.typing` at most once per this interval (I-11). */
  typingMinIntervalMs: 2_000,
  /**
   * The server forwards at most one `chat.typing` per connection and match per
   * `typingMinIntervalMs - typingIntervalToleranceMs`; excess is dropped silently. The tolerance keeps
   * network jitter from dropping a well-behaved client's trailing `typing: false` (I-11).
   */
  typingIntervalToleranceMs: 500,
  /** Client heartbeat interval for the auto-responded ping frame. */
  pingIntervalMs: 25_000,
  /** The client treats the connection as lost if no pong arrives within this time. */
  pongTimeoutMs: 10_000,
  /**
   * `chat.report` limit per session (keyed by sessionId, in the I-20 limit state, so it survives
   * reconnects and new tabs): at most `count` stored reports per sliding `windowMs`; a repeat for the
   * same match is not counted (I-21).
   */
  reportRate: { count: 5, windowMs: 60 * 60_000 },
  /** How long a report is kept before the expiry alarm deletes it (reviewed by I-31 / I-33). */
  reportTtlMs: 30 * 24 * 60 * 60_000,
  /**
   * Most reports kept per reporting session; a further report replaces that session's oldest one, so one
   * session can never hold more than this share of the store (I-21).
   */
  reportMaxPerSession: 20,
  /**
   * Most reports kept at once (all sessions); a further report replaces the oldest one, so a new report is
   * never refused for lack of space (I-21).
   */
  reportMaxStored: 10_000,
  /**
   * Most blocks one session keeps; a further block replaces that session's oldest one, so blocking
   * never fails and storage stays bounded (I-21). A session needs this many matches to get there.
   */
  blockMaxPerSession: 100,
  /** Upper bound on a Turnstile response token accepted by `POST /api/session`. */
  turnstileTokenMaxLength: 2_048,
  /**
   * POP reactions (`chat.react`) per session, all kinds together: at most `count` accepted per sliding
   * `windowMs` (provisional; docs/pop-reactions-plan.md §7). Over it → `rate_limited`, not relayed.
   */
  reactionRate: { count: 5, windowMs: 10_000 },
  /** Minimum gap between two accepted reactions of a session (provisional, as above). */
  reactionMinIntervalMs: 700,
  /**
   * The server accepts reactions `reactionMinIntervalMs - reactionIntervalToleranceMs` apart, so a client
   * that waits the full interval is not refused (a refusal counts as a violation) when network jitter
   * brings two reactions closer together on arrival. Clients still wait `reactionMinIntervalMs`.
   */
  reactionIntervalToleranceMs: 200,
  /** Client only: reaction animations at once, sent and received together (plan §7). */
  reactionMaxConcurrent: 3,
  /** Client only: the longest reaction animation (plan §4; `pop` is a little shorter). */
  reactionAnimationMs: 1_500,
} as const);

export type Limits = typeof LIMITS;
