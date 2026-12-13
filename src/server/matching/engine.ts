import { PROTOCOL_VERSION } from "../../shared/protocol";
import type { MatchLocale, Profile } from "../../shared/schemas";
import type { ChatEndedReason, ServerEvent, SessionState } from "../../shared/types";

/**
 * Random 1:1 matchmaking (I-08): the waiting queue, candidate selection and pairs, as pure functions
 * over an immutable state. The Coordinator DO keeps one `MatchingState` in memory, mirrors every
 * changed record into the connection's attachment and sends the returned events; on wake-up it rebuilds
 * the state from the attachments with `restore`.
 *
 * - **Only the optional profile.** A connection is its internal `sessionId`, its queue / match fields
 *   and, while waiting, the optional profile the user typed on the top screen (nickname, age group,
 *   region; `shared/schemas/profile.ts`) and the display language the client reported (`locale`). No IP,
 *   user agent, location or anything inferred about the user exists here, and none may be added. The
 *   profile is only handed to the partner; it never decides who meets whom.
 * - **Selection is random** among the eligible waiting connections (`randomIndex`), not FIFO, so two
 *   colluding clients cannot target each other (or a victim) by timing their joins. The display language
 *   is a soft preference (MATCH-01, `pickPartner`): two connections whose reported display languages
 *   differ wait apart for at most `localePreferenceMs`; after that a waiter is paired with anyone, by the
 *   next join or by `pairOverdue` (the DO's alarm), so no language group is starved. The queue is still kept oldest first,
 *   which keeps `restore` and tests deterministic; the queue timeout (`expireWaiters`, I-12) bounds how
 *   long anyone waits.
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
  /**
   * Set while `WAITING`: the profile given with `queue.join` (never logged). It is handed to the partner
   * in `match.found` and dropped as soon as the connection leaves the queue.
   */
  readonly profile: Profile | null;
  /**
   * Set while `WAITING` if the client reported one: its display language, a matching hint only. Never
   * sent to anyone, dropped as soon as the connection leaves the queue.
   */
  readonly locale: MatchLocale | null;
  /**
   * Set while `WAITING` after a chat: the partner of that chat (its `lastPartnerSessionId` at the join).
   * The two are paired again only when nobody else is eligible (UI-08). Never sent to anyone.
   */
  readonly previousPartnerSessionId: string | null;
  /**
   * Set while `MATCHED`: when the chat ends (server time, TIMER-02). Both sides of a pair hold the same
   * value; at or after it the chat ends with `chat.ended{expired}` (`expireChats`).
   */
  readonly endsAt: number | null;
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

/** Excludes nothing (tests and tools; the DO supplies blocks from its `blocks` table, I-21). */
export const noExclusion: PairExclusion = () => false;

/**
 * Milliseconds the session must still wait before it may join again; `0` if it may join now. The DO
 * answers from the session's limit state (I-20, protocol §8). Must be synchronous.
 */
export type RequeueCooldown = (sessionId: string, now: number) => number;

/** No cooldown (engine tests). */
export const noCooldown: RequeueCooldown = () => 0;

export interface JoinContext<K> {
  /** Server time of the event. */
  readonly now: number;
  readonly queueTimeoutMs: number;
  /** Most connections that may wait at once (`LIMITS.queueMaxLength`). */
  readonly queueMaxLength: number;
  /** `retryAfterMs` sent with `queue_full`. */
  readonly queueFullRetryAfterMs: number;
  /**
   * After this long in the queue a waiter is paired with the next joiner whatever their display
   * languages (`LIMITS.matchLocalePreferenceMs`); before it, same-language waiters are preferred.
   */
  readonly localePreferenceMs: number;
  /** Length of a chat from pairing (`LIMITS.chatDurationMs`): `endsAt = now + chatDurationMs`. */
  readonly chatDurationMs: number;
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
    profile: null,
    locale: null,
    previousPartnerSessionId: null,
    endsAt: null,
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
 * cooldown → `rate_limited`; then the connection is paired with an eligible waiting connection chosen by
 * `pickPartner`, or else waits — unless `queueMaxLength` connections already wait (`queue_full`). The cap only applies
 * to connections that would have to wait: one that can be paired at once never grows the queue.
 *
 * The joiner always gets `queue.waiting` first, so every accepted join is answered the same way; when a
 * partner is found, both sides then get `match.found` with the same `matchId`. Joining clears the
 * previous match (`lastMatchId`), so it can no longer be blocked or reported (protocol §8).
 */
export function join<K>(
  state: MatchingState<K>,
  key: K,
  ctx: JoinContext<K>,
  profile: Profile = {},
  locale: MatchLocale | null = null,
): Transition<K> {
  const record = state.records.get(key);
  if (!record || (record.state !== "IDLE" && record.state !== "ENDED")) {
    return { ok: false, code: "invalid_state" };
  }
  const cooldown = ctx.requeueCooldownMs(record.sessionId, ctx.now);
  if (cooldown > 0) return { ok: false, code: "rate_limited", retryAfterMs: cooldown };

  const previousPartner = record.lastPartnerSessionId;
  const eligible = preferNewPartners(
    state,
    record.sessionId,
    previousPartner,
    state.queue.filter((other) => isEligible(state, key, record, other, ctx)),
  );
  const partner = pickPartner(state, eligible, locale, ctx);
  const expiresAt = ctx.now + ctx.queueTimeoutMs;
  const waiting: Outbound<K> = {
    to: key,
    event: { v: PROTOCOL_VERSION, type: "queue.waiting", expiresAt },
  };
  const records = new Map(state.records);

  if (partner === null) {
    if (state.queue.length >= ctx.queueMaxLength) {
      return { ok: false, code: "queue_full", retryAfterMs: ctx.queueFullRetryAfterMs };
    }
    records.set(key, {
      ...idleRecord(record.sessionId),
      state: "WAITING",
      waitingSince: ctx.now,
      queueExpiresAt: expiresAt,
      profile,
      locale,
      previousPartnerSessionId: previousPartner,
    });
    return applied({ ...state, records, queue: [...state.queue, key] }, [key], [waiting]);
  }

  const paired = pairUp(
    state,
    [partner, key],
    [state.records.get(partner) as MatchRecord, { ...record, profile }],
    ctx,
  );
  return applied(paired.state, [key, partner], [waiting, ...paired.send]);
}

/**
 * The eligible waiters without the joiner's previous partner, in either direction (the joiner's last
 * partner, or a waiter whose last partner is the joiner), unless that leaves nobody (UI-08: "Next"
 * should bring someone new, but never make anyone wait just to avoid a person; blocking does that).
 */
export function preferNewPartners<K>(
  state: MatchingState<K>,
  sessionId: string,
  previousPartnerSessionId: string | null,
  eligible: readonly K[],
): readonly K[] {
  const fresh = eligible.filter((other) => {
    const record = state.records.get(other);
    return (
      record !== undefined &&
      record.sessionId !== previousPartnerSessionId &&
      record.previousPartnerSessionId !== sessionId
    );
  });
  return fresh.length > 0 ? fresh : eligible;
}

/**
 * Pair `waiter` and `other` (both in the queue or `other` joining): both become `MATCHED` under a fresh
 * id with the same `endsAt = now + chatDurationMs`, leave the queue, and get `match.found` with the
 * other's profile, `endsAt` and the server's clock (`serverNow`). `records` holds their current records
 * (the joiner's carries the profile it joins with).
 */
function pairUp<K>(
  state: MatchingState<K>,
  [first, second]: readonly [K, K],
  [firstRecord, secondRecord]: readonly [MatchRecord, MatchRecord],
  ctx: Pick<JoinContext<K>, "newMatchId" | "now" | "chatDurationMs">,
): { state: MatchingState<K>; send: Outbound<K>[] } {
  const matchId = ctx.newMatchId();
  // Never reuse a live match id (protocol §3). A UUID v4 collision is practically impossible.
  if (state.pairs.has(matchId)) throw new Error("matchId collision");
  const endsAt = ctx.now + ctx.chatDurationMs;
  const records = new Map(state.records);
  records.set(first, matchedRecord(firstRecord.sessionId, matchId, secondRecord.sessionId, endsAt));
  records.set(
    second,
    matchedRecord(secondRecord.sessionId, matchId, firstRecord.sessionId, endsAt),
  );
  const pairs = new Map(state.pairs);
  pairs.set(matchId, [first, second]);
  const found = {
    v: PROTOCOL_VERSION,
    type: "match.found",
    matchId,
    endsAt,
    serverNow: ctx.now,
  } as const;
  return {
    state: {
      records,
      queue: state.queue.filter((other) => other !== first && other !== second),
      pairs,
    },
    send: [
      { to: second, event: { ...found, partner: firstRecord.profile ?? {} } },
      { to: first, event: { ...found, partner: secondRecord.profile ?? {} } },
    ],
  };
}

/**
 * When a waiter's display-language preference ends: `localePreferenceMs` after it joined. From then on it
 * is paired with anyone (`pickPartner`, `pairOverdue`).
 */
export function preferenceEndsAt(record: MatchRecord, localePreferenceMs: number): number | null {
  return record.state === "WAITING" && record.waitingSince !== null
    ? record.waitingSince + localePreferenceMs
    : null;
}

/**
 * The earliest preference end after `now` among the waiters; the DO arms its alarm for it. `null` while
 * fewer than two connections wait: a lone waiter has nobody to be paired with when its window ends, and
 * the next join pairs it anyway.
 */
export function nextPreferenceEnd<K>(
  state: MatchingState<K>,
  now: number,
  localePreferenceMs: number,
): number | null {
  if (state.queue.length < 2) return null;
  let earliest = Number.POSITIVE_INFINITY;
  for (const key of state.queue) {
    const record = state.records.get(key);
    const end = record ? preferenceEndsAt(record, localePreferenceMs) : null;
    if (end !== null && end > now) earliest = Math.min(earliest, end);
  }
  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * Pair waiters whose display-language preference has ended (MATCH-01) with any eligible waiter, oldest
 * overdue first, each with a random partner (`pickPartner`). Two waiters can only be in the queue
 * together because their reported languages differed, so this is what keeps the preference bounded when
 * nobody else joins. `contextFor` gives the exclusion and availability rules from the overdue waiter's
 * point of view (the DO's `joinContext`). Returns `null` if nobody could be paired.
 */
export function pairOverdue<K>(
  state: MatchingState<K>,
  now: number,
  contextFor: (key: K) => JoinContext<K>,
): Applied<K> | null {
  let current = state;
  const changed: K[] = [];
  const send: Outbound<K>[] = [];
  for (const key of state.queue) {
    const record = current.records.get(key);
    if (record?.state !== "WAITING" || !current.queue.includes(key)) continue;
    if (record.queueExpiresAt === null || record.queueExpiresAt <= now) continue;
    const ctx = contextFor(key);
    const end = preferenceEndsAt(record, ctx.localePreferenceMs);
    if (end === null || end > now || !ctx.isAvailable(key)) continue;
    const eligible = preferNewPartners(
      current,
      record.sessionId,
      record.previousPartnerSessionId,
      current.queue.filter((other) => isEligible(current, key, record, other, ctx)),
    );
    if (eligible.length === 0) continue;
    const index = ctx.randomIndex(eligible.length);
    if (!Number.isInteger(index) || index < 0 || index >= eligible.length) {
      throw new RangeError("randomIndex out of range");
    }
    const partner = eligible[index] as K;
    const paired = pairUp(
      current,
      [key, partner],
      [record, current.records.get(partner) as MatchRecord],
      ctx,
    );
    current = paired.state;
    changed.push(key, partner);
    send.push(...paired.send);
  }
  return changed.length > 0 ? applied(current, changed, send) : null;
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
 * How each side of an ending chat is told (protocol §5). `self` is the side that caused the end; `null`
 * means it gets no event (its connection is gone). The partner always gets `chat.ended{partner}`.
 */
export interface ChatEndReasons {
  readonly self: ChatEndedReason | null;
  readonly partner: ChatEndedReason;
}

/**
 * The one transition that ends a chat (I-10): `key`'s pair is removed from the index and both sides
 * become `ENDED` in the same step, each keeping the match as `lastMatchId` / `lastPartnerSessionId` for
 * block / report (protocol §5, §8). Every end goes through here — `chat.leave` (`leave`), a lost
 * connection (`removeConnection`) and `chat.block` (I-21, DO) with `{ self: "blocked", partner:
 * "partner_left" }` — so `chat.ended` is sent at most once per side and match: afterwards neither side
 * is `MATCHED` any more, so a second end, a late close or a crossing `chat.send` finds nothing to end
 * or relay. Events are ordered self first, then partner.
 *
 * Returns `null` if `key` is not `MATCHED` (nothing to end). A partner that is missing from the state
 * or no longer in this match is left alone; only `key` ends then.
 */
export function endChat<K>(
  state: MatchingState<K>,
  key: K,
  reasons: ChatEndReasons,
): Applied<K> | null {
  const record = state.records.get(key);
  if (record?.state !== "MATCHED" || record.matchId === null) return null;
  const { matchId } = record;
  const records = new Map(state.records);
  const pairs = new Map(state.pairs);
  const pair = pairs.get(matchId);
  pairs.delete(matchId);

  const changed: K[] = [key];
  const send: Outbound<K>[] = [];
  records.set(key, endedRecord(record));
  if (reasons.self !== null) send.push({ to: key, event: chatEnded(matchId, reasons.self) });

  const partner = pair?.find((member) => member !== key);
  const partnerRecord = partner === undefined ? undefined : records.get(partner);
  if (
    partner !== undefined &&
    partnerRecord?.state === "MATCHED" &&
    partnerRecord.matchId === matchId
  ) {
    records.set(partner, endedRecord(partnerRecord));
    changed.push(partner);
    send.push({ to: partner, event: chatEnded(matchId, reasons.partner) });
  }
  return applied({ ...state, records, pairs }, changed, send);
}

/**
 * The other side of `key`'s current pair, resolved from the pair index; `undefined` if `key` is not
 * `MATCHED` or its pair entry does not contain it. Used by the DO to check the partner's connection.
 */
export function partnerOf<K>(state: MatchingState<K>, key: K): K | undefined {
  const record = state.records.get(key);
  if (record?.state !== "MATCHED" || record.matchId === null) return undefined;
  const pair = state.pairs.get(record.matchId);
  if (!pair || (pair[0] !== key && pair[1] !== key)) return undefined;
  return pair[0] === key ? pair[1] : pair[0];
}

/** The answer to a `chat.leave` that does not target the sender's current match (protocol §5 rule 1). */
export interface StaleMatch {
  readonly ok: false;
  readonly code: "stale_match";
}

/**
 * `chat.leave` (protocol §5): allowed only while `MATCHED`, for the current match. Both sides become
 * `ENDED`: the sender gets `chat.ended{left}`, the partner `chat.ended{partner_left}`. Anything else —
 * another `matchId`, or a leave crossing an end that already happened (a second leave, the partner's
 * leave or disconnect, session expiry) — is `stale_match` and changes nothing.
 */
export function leave<K>(
  state: MatchingState<K>,
  key: K,
  matchId: string,
): Applied<K> | StaleMatch {
  const record = state.records.get(key);
  const ended =
    record?.state === "MATCHED" && record.matchId === matchId
      ? endChat(state, key, { self: "left", partner: "partner_left" })
      : null;
  return ended ?? { ok: false, code: "stale_match" };
}

/**
 * Time limit (TIMER-02, docs/protocol.md §11): every pair whose `endsAt <= now` ends through `endChat`
 * with `chat.ended{expired}` on both sides. Returns `null` when nothing is due. Reads the record's
 * current `endsAt`, so a deadline that has moved (a later extension, #104) ends nothing early, and an
 * already ended pair is not in `pairs` any more, so nothing ends twice.
 */
export function expireChats<K>(state: MatchingState<K>, now: number): Applied<K> | null {
  let current = state;
  const changed: K[] = [];
  const send: Outbound<K>[] = [];
  for (const [first] of state.pairs.values()) {
    const record = current.records.get(first);
    if (record?.state !== "MATCHED" || record.endsAt === null || record.endsAt > now) continue;
    const ended = endChat(current, first, { self: "expired", partner: "expired" });
    if (!ended) continue;
    current = ended.state;
    changed.push(...ended.changed);
    send.push(...ended.send);
  }
  return changed.length > 0 ? applied(current, changed, send) : null;
}

/** The earliest `endsAt` among the current pairs, or `null` when nobody is chatting. */
export function earliestChatEnd<K>(state: MatchingState<K>): number | null {
  let earliest = Number.POSITIVE_INFINITY;
  for (const [first] of state.pairs.values()) {
    const endsAt = state.records.get(first)?.endsAt;
    if (endsAt !== null && endsAt !== undefined) earliest = Math.min(earliest, endsAt);
  }
  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * The connection is gone (ADR-004): forget it. A queue entry is dropped; an active chat ends through
 * `endChat` and the partner becomes `ENDED` with `chat.ended{partner_disconnected}`, keeping this match
 * as its last one for block / report. Unknown keys are a no-op, so calling it twice is safe; so is
 * removing a connection whose chat already ended (its partner is not told twice).
 */
export function removeConnection<K>(state: MatchingState<K>, key: K): Applied<K> {
  if (!state.records.has(key)) return applied(state, [], []);
  const ended = endChat(state, key, { self: null, partner: "partner_disconnected" });
  const base = ended?.state ?? state;
  const records = new Map(base.records);
  records.delete(key);
  return applied(
    { ...base, records, queue: base.queue.filter((other) => other !== key) },
    ended?.changed.filter((other) => other !== key) ?? [],
    ended?.send ?? [],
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
 * share the `matchId`, name each other as partner and hold the same `endsAt`; any other `MATCHED` record ends as if its partner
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
      rb.partnerSessionId === ra.sessionId &&
      ra.endsAt === rb.endsAt
    ) {
      pairs.set(matchId, [a as K, b as K]);
      continue;
    }
    for (const member of members) {
      records.set(member, endedRecord(records.get(member) as MatchRecord));
      changed.push(member);
      send.push({ to: member, event: chatEnded(matchId, "partner_disconnected") });
    }
  }

  waiting.sort((x, y) => x[1] - y[1]);
  const state: MatchingState<K> = { records, queue: waiting.map(([key]) => key), pairs };
  return { ...applied(state, changed, send), invalid };
}

/**
 * Whether a record's fields fit its state, exactly as the transitions write them: queue times only
 * while `WAITING`, the current match and partner only while `MATCHED`, the last match and partner only
 * (and always) while `ENDED`, nothing while `IDLE`; `endsAt` only (and always) while `MATCHED`.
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
      return (
        noWaiting &&
        noMatch &&
        noLast &&
        record.profile === null &&
        record.locale === null &&
        record.previousPartnerSessionId === null &&
        record.endsAt === null
      );
    case "WAITING":
      return (
        waiting &&
        noMatch &&
        noLast &&
        record.previousPartnerSessionId !== record.sessionId &&
        record.endsAt === null
      );
    case "MATCHED":
      return (
        noWaiting &&
        matched &&
        noLast &&
        record.profile === null &&
        record.locale === null &&
        record.previousPartnerSessionId === null &&
        record.partnerSessionId !== record.sessionId &&
        record.endsAt !== null
      );
    case "ENDED":
      return (
        noWaiting &&
        noMatch &&
        last &&
        record.profile === null &&
        record.locale === null &&
        record.previousPartnerSessionId === null &&
        record.endsAt === null
      );
    default:
      return false;
  }
}

/**
 * The partner for a joiner among the eligible waiters (MATCH-01, docs/feature-expansion-plan.md §3), or
 * `null` to wait:
 *
 * 1. Waiters whose preference has ended (waited `localePreferenceMs`) come first, whatever their
 *    language: a random one of them. So the preference delays a waiter by that long at most.
 * 2. Otherwise a random waiter with the joiner's display language.
 * 3. Otherwise a random waiter whose language is unknown, or any waiter if the joiner's is.
 * 4. Otherwise (every waiter reported a different language and is still within its window) the joiner
 *    waits too; `pairOverdue` pairs them when the first window ends, if nobody else came.
 *
 * Every step is random within its group, so join timing still cannot target a specific person.
 */
export function pickPartner<K>(
  state: MatchingState<K>,
  candidates: readonly K[],
  locale: MatchLocale | null,
  ctx: Pick<JoinContext<K>, "now" | "localePreferenceMs" | "randomIndex">,
): K | null {
  if (candidates.length === 0) return null;
  const recordOf = (other: K) => state.records.get(other) as MatchRecord;
  const overdue = candidates.filter((other) => {
    const end = preferenceEndsAt(recordOf(other), ctx.localePreferenceMs);
    return end !== null && end <= ctx.now;
  });
  const sameLocale =
    locale === null ? [] : candidates.filter((other) => recordOf(other).locale === locale);
  const compatible =
    locale === null ? candidates : candidates.filter((other) => recordOf(other).locale === null);
  const pool = overdue.length > 0 ? overdue : sameLocale.length > 0 ? sameLocale : compatible;
  if (pool.length === 0) return null;
  const index = ctx.randomIndex(pool.length);
  if (!Number.isInteger(index) || index < 0 || index >= pool.length) {
    throw new RangeError("randomIndex out of range");
  }
  return pool[index] as K;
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
    // A queue entry past its expiry is never picked, even if `expireWaiters` (I-12) has not removed it
    // with `queue.left{expired}` yet. The DO runs that before every event, so it never lingers here.
    candidate.queueExpiresAt !== null &&
    candidate.queueExpiresAt > ctx.now &&
    candidate.sessionId !== record.sessionId &&
    ctx.isAvailable(other) &&
    !ctx.isExcluded(record.sessionId, candidate.sessionId) &&
    !ctx.isExcluded(candidate.sessionId, record.sessionId)
  );
}

function matchedRecord(
  sessionId: string,
  matchId: string,
  partnerSessionId: string,
  endsAt: number,
): MatchRecord {
  return { ...idleRecord(sessionId), state: "MATCHED", matchId, partnerSessionId, endsAt };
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

function chatEnded(matchId: string, reason: ChatEndedReason): ServerEvent {
  return { v: PROTOCOL_VERSION, type: "chat.ended", matchId, reason };
}

function applied<K>(
  state: MatchingState<K>,
  changed: readonly K[],
  send: readonly Outbound<K>[],
): Applied<K> {
  return { ok: true, state, changed, send };
}
