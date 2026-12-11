import { PROTOCOL_VERSION } from "../../shared/protocol";
import type { ServerEvent, SessionState } from "../../shared/types";

/**
 * Random 1:1 matchmaking (I-08): the waiting queue, candidate selection and pairs, as pure functions
 * over an immutable state. The Coordinator DO keeps one `MatchingState` in memory, mirrors every
 * changed record into the connection's attachment and sends the returned events; on wake-up it rebuilds
 * the state from the attachments with `restore`.
 *
 * - **No attributes.** A connection is only its internal `sessionId` and its queue / match fields. No
 *   profile, location, language, IP, user agent or similar exists here, and none may be added.
 * - **Selection is uniformly random** among the eligible waiting connections (`randomIndex`), not
 *   FIFO: the order or time of joining does not decide who meets whom, so two colluding clients cannot
 *   target each other (or a victim) by timing their joins. The queue is still kept oldest first, which
 *   keeps `restore` and tests deterministic; the queue timeout (I-12) bounds how long anyone waits.
 * - **Self and double matches are impossible**: only `WAITING` connections are candidates, never the
 *   joining connection or another connection of the same session, and a pair removes both sides from
 *   the queue in the same transition.
 * - **Exclusion** (I-21): `isExcluded` is asked in both directions, so a one-sided block keeps both
 *   sessions apart. The default excludes nothing.
 * - **Availability.** A waiter whose connection is already on its way out (a CLOSING socket whose close
 *   event has not run yet) is skipped via `isAvailable`, so nobody is paired with a ghost; its close
 *   event removes it later. Waiters past `queueExpiresAt` are skipped too.
 * - States are copied on every transition (O(n) in connections). n is bounded by
 *   `LIMITS.maxConnections` (≈100 in the MVP), so this stays cheap and keeps transitions pure.
 * - Keys (`K`) identify one connection — the DO uses the WebSocket itself — so ending a connection never
 *   touches a newer connection of the same session.
 *
 * Nothing here holds message text, tokens, cookies or IPs.
 */

/** The per-connection matching fields. Identical to the matching part of the connection attachment. */
export interface MatchRecord {
  readonly sessionId: string;
  readonly state: SessionState;
  /** Set while `WAITING`: when the connection joined the queue. */
  readonly waitingSince: number | null;
  /** Set while `WAITING`: when the queue entry expires (`queue.left{expired}`, I-12). */
  readonly queueExpiresAt: number | null;
  /** Set while `MATCHED`. */
  readonly matchId: string | null;
  readonly partnerSessionId: string | null;
  /** Set while `ENDED`: the previous match and partner, for block / report (protocol §5). */
  readonly lastMatchId: string | null;
  readonly lastPartnerSessionId: string | null;
}

export interface MatchingState<K> {
  /** Every live connection known to the engine. */
  readonly records: ReadonlyMap<K, MatchRecord>;
  /** The `WAITING` connections, oldest first. */
  readonly queue: readonly K[];
  /** The `MATCHED` connections by `matchId`: always exactly two. */
  readonly pairs: ReadonlyMap<string, readonly [K, K]>;
}

/** One event for one connection. */
export interface Outbound<K> {
  readonly to: K;
  readonly event: ServerEvent;
}

/** An accepted transition: the new state, the records to persist and the events to send, in order. */
export interface Applied<K> {
  readonly ok: true;
  readonly state: MatchingState<K>;
  /** Connections whose record changed (removed connections are not listed). */
  readonly changed: readonly K[];
  readonly send: readonly Outbound<K>[];
}

/** A rejected event: nothing changed (protocol §5, §6). */
export type Rejection =
  | { readonly ok: false; readonly code: "invalid_state" }
  | {
      readonly ok: false;
      readonly code: "rate_limited" | "queue_full";
      readonly retryAfterMs: number;
    };

export type Transition<K> = Applied<K> | Rejection;

/**
 * Whether two sessions must never be paired (I-21 supplies blocks). Asked in both directions.
 * Must be synchronous: it runs inside a transition, where no `await` may happen.
 */
export type PairExclusion = (sessionId: string, otherSessionId: string) => boolean;

/** Default exclusion until I-21: none. */
export const noExclusion: PairExclusion = () => false;

/**
 * Milliseconds the session must still wait before it may join again; `0` if it may join now.
 * Hook for I-20 (requeue cooldown per `sessionId`, protocol §8). Must be synchronous.
 */
export type RequeueCooldown = (sessionId: string, now: number) => number;

/** Default cooldown until I-20: none. */
export const noCooldown: RequeueCooldown = () => 0;

export interface JoinContext<K> {
  /** Server time of the event. */
  readonly now: number;
  readonly queueTimeoutMs: number;
  /** Most connections that may wait at once (`LIMITS.queueMaxLength`). */
  readonly queueMaxLength: number;
  /** `retryAfterMs` sent with `queue_full`. */
  readonly queueFullRetryAfterMs: number;
  /** A uniformly random integer in `[0, n)`; see `secureRandomIndex`. */
  readonly randomIndex: (n: number) => number;
  /** A fresh, unguessable match id; see `newMatchId`. */
  readonly newMatchId: () => string;
  readonly isExcluded: PairExclusion;
  readonly requeueCooldownMs: RequeueCooldown;
  /**
   * Whether a waiting connection can still receive a match right now (the DO: socket OPEN and not
   * ended). Unavailable waiters are never picked. Must be synchronous.
   */
  readonly isAvailable: (key: K) => boolean;
}

export function emptyMatchingState<K>(): MatchingState<K> {
  return { records: new Map(), queue: [], pairs: new Map() };
}

/** The record of a new connection: always `IDLE` (protocol §4). */
export function idleRecord(sessionId: string): MatchRecord {
  return {
    sessionId,
    state: "IDLE",
    waitingSince: null,
    queueExpiresAt: null,
    matchId: null,
    partnerSessionId: null,
    lastMatchId: null,
    lastPartnerSessionId: null,
  };
}

/** Register a new connection in `IDLE`. */
export function addConnection<K>(
  state: MatchingState<K>,
  key: K,
  sessionId: string,
): MatchingState<K> {
  if (state.records.has(key)) throw new Error("connection already registered");
  const records = new Map(state.records);
  records.set(key, idleRecord(sessionId));
  return { ...state, records };
}

/**
 * `queue.join` (protocol §5): allowed in `IDLE` and `ENDED`. Rule order: wrong state → `invalid_state`;
 * cooldown → `rate_limited`; then the connection is paired with a random eligible waiting connection,
 * or else waits — unless `queueMaxLength` connections already wait (`queue_full`). The cap only applies
 * to connections that would have to wait: one that can be paired at once never grows the queue.
 *
 * The joiner always gets `queue.waiting` first, so every accepted join is answered the same way; when a
 * partner is found, both sides then get `match.found` with the same `matchId`. Joining clears the
 * previous match (`lastMatchId`), so it can no longer be blocked or reported (protocol §8).
 */
export function join<K>(state: MatchingState<K>, key: K, ctx: JoinContext<K>): Transition<K> {
  const record = state.records.get(key);
  if (!record || (record.state !== "IDLE" && record.state !== "ENDED")) {
    return { ok: false, code: "invalid_state" };
  }
  const cooldown = ctx.requeueCooldownMs(record.sessionId, ctx.now);
  if (cooldown > 0) return { ok: false, code: "rate_limited", retryAfterMs: cooldown };

  const candidates = state.queue.filter((other) => isEligible(state, key, record, other, ctx));
  const expiresAt = ctx.now + ctx.queueTimeoutMs;
  const waiting: Outbound<K> = {
    to: key,
    event: { v: PROTOCOL_VERSION, type: "queue.waiting", expiresAt },
  };
  const records = new Map(state.records);

  if (candidates.length === 0) {
    if (state.queue.length >= ctx.queueMaxLength) {
      return { ok: false, code: "queue_full", retryAfterMs: ctx.queueFullRetryAfterMs };
    }
    records.set(key, {
      ...idleRecord(record.sessionId),
      state: "WAITING",
      waitingSince: ctx.now,
      queueExpiresAt: expiresAt,
    });
    return applied({ ...state, records, queue: [...state.queue, key] }, [key], [waiting]);
  }

  const index = ctx.randomIndex(candidates.length);
  if (!Number.isInteger(index) || index < 0 || index >= candidates.length) {
    throw new RangeError("randomIndex out of range");
  }
  const partner = candidates[index] as K;
  const partnerRecord = state.records.get(partner) as MatchRecord;
  const matchId = ctx.newMatchId();
  // Never reuse a live match id (protocol §3). A UUID v4 collision is practically impossible.
  if (state.pairs.has(matchId)) throw new Error("matchId collision");

  records.set(key, matchedRecord(record.sessionId, matchId, partnerRecord.sessionId));
  records.set(partner, matchedRecord(partnerRecord.sessionId, matchId, record.sessionId));
  const pairs = new Map(state.pairs);
  pairs.set(matchId, [partner, key]);
  const found = { v: PROTOCOL_VERSION, type: "match.found", matchId } as const;
  return applied(
    { records, queue: state.queue.filter((other) => other !== partner), pairs },
    [key, partner],
    [waiting, { to: key, event: found }, { to: partner, event: found }],
  );
}

/** `queue.cancel` (protocol §5): `WAITING` → `IDLE` with `queue.left{cancelled}`; else `invalid_state`. */
export function cancel<K>(state: MatchingState<K>, key: K): Transition<K> {
  const record = state.records.get(key);
  if (record?.state !== "WAITING") return { ok: false, code: "invalid_state" };
  const records = new Map(state.records);
  records.set(key, idleRecord(record.sessionId));
  return applied(
    { ...state, records, queue: state.queue.filter((other) => other !== key) },
    [key],
    [{ to: key, event: { v: PROTOCOL_VERSION, type: "queue.left", reason: "cancelled" } }],
  );
}

/**
 * The connection is gone (ADR-004): forget it. A queue entry is dropped; an active chat ends and the
 * partner becomes `ENDED` with `chat.ended{partner_disconnected}`, keeping this match as its last one
 * for block / report. Unknown keys are a no-op, so calling it twice is safe.
 */
export function removeConnection<K>(state: MatchingState<K>, key: K): Applied<K> {
  const record = state.records.get(key);
  if (!record) return applied(state, [], []);
  const records = new Map(state.records);
  records.delete(key);
  const next: MatchingState<K> = {
    ...state,
    records,
    queue: state.queue.filter((other) => other !== key),
  };
  if (record.state !== "MATCHED" || record.matchId === null) return applied(next, [], []);

  const pairs = new Map(state.pairs);
  const pair = pairs.get(record.matchId);
  pairs.delete(record.matchId);
  const partner = pair?.find((member) => member !== key);
  const partnerRecord = partner === undefined ? undefined : records.get(partner);
  if (partner === undefined || partnerRecord === undefined) {
    return applied({ ...next, pairs }, [], []);
  }
  records.set(partner, endedRecord(partnerRecord));
  return applied(
    { ...next, records, pairs },
    [partner],
    [{ to: partner, event: chatEnded(record.matchId) }],
  );
}

/** The result of `restore`: like a transition, plus the connections whose record cannot be trusted. */
export interface Restored<K> extends Applied<K> {
  /** Inconsistent records; the caller ends these connections (they are not in `state`). */
  readonly invalid: readonly K[];
}

/**
 * Rebuild the state from the records that survived hibernation (ADR-003). The queue is ordered by
 * `waitingSince` (ties keep the input order). A pair is kept only if exactly two `MATCHED` records
 * share the `matchId` and name each other as partner; any other `MATCHED` record ends as if its partner
 * had disconnected (`ENDED`, `chat.ended{partner_disconnected}`). Records that break their state's
 * invariants (`isConsistentRecord`) are returned as `invalid`; their partner, if any, then ends too.
 */
export function restore<K>(entries: Iterable<readonly [K, MatchRecord]>): Restored<K> {
  const records = new Map<K, MatchRecord>();
  const invalid: K[] = [];
  const waiting: [K, number][] = [];
  const byMatch = new Map<string, K[]>();

  for (const [key, record] of entries) {
    if (records.has(key)) continue;
    if (!isConsistentRecord(record)) {
      invalid.push(key);
      continue;
    }
    if (record.state === "WAITING" && record.waitingSince !== null) {
      waiting.push([key, record.waitingSince]);
    } else if (record.state === "MATCHED" && record.matchId !== null) {
      const members = byMatch.get(record.matchId) ?? [];
      members.push(key);
      byMatch.set(record.matchId, members);
    }
    records.set(key, record);
  }

  const pairs = new Map<string, readonly [K, K]>();
  const changed: K[] = [];
  const send: Outbound<K>[] = [];
  for (const [matchId, members] of byMatch) {
    const [a, b] = members;
    const ra = a === undefined ? undefined : records.get(a);
    const rb = b === undefined ? undefined : records.get(b);
    if (
      members.length === 2 &&
      ra !== undefined &&
      rb !== undefined &&
      ra.sessionId !== rb.sessionId &&
      ra.partnerSessionId === rb.sessionId &&
      rb.partnerSessionId === ra.sessionId
    ) {
      pairs.set(matchId, [a as K, b as K]);
      continue;
    }
    for (const member of members) {
      records.set(member, endedRecord(records.get(member) as MatchRecord));
      changed.push(member);
      send.push({ to: member, event: chatEnded(matchId) });
    }
  }

  waiting.sort((x, y) => x[1] - y[1]);
  const state: MatchingState<K> = { records, queue: waiting.map(([key]) => key), pairs };
  return { ...applied(state, changed, send), invalid };
}

/**
 * Whether a record's fields fit its state, exactly as the transitions write them: queue times only
 * while `WAITING`, the current match and partner only while `MATCHED`, the last match and partner only
 * (and always) while `ENDED`, nothing while `IDLE`.
 */
export function isConsistentRecord(record: MatchRecord): boolean {
  const waiting = record.waitingSince !== null && record.queueExpiresAt !== null;
  const noWaiting = record.waitingSince === null && record.queueExpiresAt === null;
  const matched = record.matchId !== null && record.partnerSessionId !== null;
  const noMatch = record.matchId === null && record.partnerSessionId === null;
  const last = record.lastMatchId !== null && record.lastPartnerSessionId !== null;
  const noLast = record.lastMatchId === null && record.lastPartnerSessionId === null;
  switch (record.state) {
    case "IDLE":
      return noWaiting && noMatch && noLast;
    case "WAITING":
      return waiting && noMatch && noLast;
    case "MATCHED":
      return noWaiting && matched && noLast && record.partnerSessionId !== record.sessionId;
    case "ENDED":
      return noWaiting && noMatch && last;
    default:
      return false;
  }
}

function isEligible<K>(
  state: MatchingState<K>,
  key: K,
  record: MatchRecord,
  other: K,
  ctx: JoinContext<K>,
): boolean {
  if (other === key) return false;
  const candidate = state.records.get(other);
  return (
    candidate !== undefined &&
    candidate.state === "WAITING" &&
    // A queue entry past its expiry is never picked. Removing it with `queue.left{expired}` is I-12's
    // alarm; until then it only lingers in the queue (and counts toward the cap).
    candidate.queueExpiresAt !== null &&
    candidate.queueExpiresAt > ctx.now &&
    candidate.sessionId !== record.sessionId &&
    ctx.isAvailable(other) &&
    !ctx.isExcluded(record.sessionId, candidate.sessionId) &&
    !ctx.isExcluded(candidate.sessionId, record.sessionId)
  );
}

function matchedRecord(sessionId: string, matchId: string, partnerSessionId: string): MatchRecord {
  return { ...idleRecord(sessionId), state: "MATCHED", matchId, partnerSessionId };
}

/** `MATCHED` → `ENDED`, moving the match to `lastMatchId` / `lastPartnerSessionId`. */
function endedRecord(record: MatchRecord): MatchRecord {
  return {
    ...idleRecord(record.sessionId),
    state: "ENDED",
    lastMatchId: record.matchId,
    lastPartnerSessionId: record.partnerSessionId,
  };
}

function chatEnded(matchId: string): ServerEvent {
  return { v: PROTOCOL_VERSION, type: "chat.ended", matchId, reason: "partner_disconnected" };
}

function applied<K>(
  state: MatchingState<K>,
  changed: readonly K[],
  send: readonly Outbound<K>[],
): Applied<K> {
  return { ok: true, state, changed, send };
}
