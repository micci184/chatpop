import { describe, expect, it } from "vitest";
import {
  type Applied,
  addConnection,
  cancel,
  earliestChatEnd,
  earliestQueueExpiry,
  emptyMatchingState,
  expireChats,
  expireWaiters,
  isConsistentRecord,
  type JoinContext,
  join,
  leave,
  type MatchingState,
  nextDeadline,
  noCooldown,
  noExclusion,
  removeConnection,
  restore,
  type Transition,
} from "../../src/server/matching";

// Expiry (I-12) on the pure engine with an injected clock: queue timeout boundaries, many waiters in one
// alarm run, races with matching and cancel, late / repeated alarms, and the multiplexed deadline.

type Key = string;

const T0 = 1_000_000;
const TIMEOUT = 300_000;
const LEFT_EXPIRED = { v: 7, type: "queue.left", reason: "expired" };

function sequentialIds(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

function context(now: number, overrides: Partial<JoinContext<Key>> = {}): JoinContext<Key> {
  return {
    now,
    queueTimeoutMs: TIMEOUT,
    queueMaxLength: 100,
    queueFullRetryAfterMs: 10_000,
    localePreferenceMs: 10_000,
    chatDurationMs: 300_000,
    randomIndex: () => 0,
    newMatchId: sequentialIds(),
    // Keep the joiners apart so they all wait (unless a test overrides it).
    isExcluded: () => true,
    requeueCooldownMs: noCooldown,
    isAvailable: () => true,
    ...overrides,
  };
}

const sid = (key: Key) => `session-${key}`;

function withConnections(...keys: Key[]): MatchingState<Key> {
  return keys.reduce(
    (state, key) => addConnection(state, key, sid(key)),
    emptyMatchingState<Key>(),
  );
}

function ok<K>(transition: Transition<K>): Applied<K> {
  if (!transition.ok) throw new Error(`rejected: ${transition.code}`);
  return transition;
}

/** `keys` join one after another, `step` ms apart starting at `T0`; all of them wait. */
function waiting(keys: Key[], step = 0): MatchingState<Key> {
  let state = withConnections(...keys);
  keys.forEach((key, i) => {
    state = ok(join(state, key, context(T0 + i * step))).state;
  });
  return state;
}

describe("expireWaiters", () => {
  it("does nothing before queueExpiresAt (returns null, state untouched)", () => {
    const state = waiting(["a"]);
    expect(expireWaiters(state, T0)).toBeNull();
    expect(expireWaiters(state, T0 + TIMEOUT - 1)).toBeNull();
  });

  it("expires a waiter exactly at queueExpiresAt: IDLE + queue.left{expired}", () => {
    const state = waiting(["a"]);
    expect(state.records.get("a")?.queueExpiresAt).toBe(T0 + TIMEOUT);
    const result = expireWaiters(state, T0 + TIMEOUT);
    expect(result).not.toBeNull();
    const { state: next, changed, send } = result as Applied<Key>;
    expect(changed).toEqual(["a"]);
    expect(send).toEqual([{ to: "a", event: LEFT_EXPIRED }]);
    expect(next.queue).toEqual([]);
    const record = next.records.get("a");
    expect(record).toMatchObject({
      sessionId: sid("a"),
      state: "IDLE",
      waitingSince: null,
      queueExpiresAt: null,
    });
    expect(isConsistentRecord(record as never)).toBe(true);
  });

  it("expires every due waiter in one run, in queue order, and keeps the rest queued in order", () => {
    // a..e join 1 s apart; at T0 + TIMEOUT + 2 s, a, b and c are due.
    const state = waiting(["a", "b", "c", "d", "e"], 1_000);
    const result = expireWaiters(state, T0 + TIMEOUT + 2_000) as Applied<Key>;
    expect(result.changed).toEqual(["a", "b", "c"]);
    expect(result.send.map(({ to }) => to)).toEqual(["a", "b", "c"]);
    for (const { event } of result.send) expect(event).toEqual(LEFT_EXPIRED);
    expect(result.state.queue).toEqual(["d", "e"]);
    expect(result.state.records.get("d")?.state).toBe("WAITING");
    expect(result.state.records.get("c")?.state).toBe("IDLE");
  });

  it("expires many waiters at once (a long-delayed alarm)", () => {
    const keys = Array.from({ length: 100 }, (_, i) => `w${i}`);
    const state = waiting(keys, 10);
    const result = expireWaiters(state, T0 + 10 * TIMEOUT) as Applied<Key>;
    expect(result.changed).toHaveLength(100);
    expect(result.state.queue).toEqual([]);
    expect([...result.state.records.values()].every((r) => r.state === "IDLE")).toBe(true);
  });

  it("is idempotent: a second (repeated or late) run finds nothing", () => {
    const state = waiting(["a", "b"], 1_000);
    const first = expireWaiters(state, T0 + TIMEOUT + 5_000) as Applied<Key>;
    expect(expireWaiters(first.state, T0 + TIMEOUT + 5_000)).toBeNull();
    expect(expireWaiters(first.state, T0 + 100 * TIMEOUT)).toBeNull();
  });

  it("an early run expires nothing and a later one still does", () => {
    const state = waiting(["a"]);
    expect(expireWaiters(state, T0 + TIMEOUT - 1)).toBeNull();
    expect(expireWaiters(state, T0 + TIMEOUT)?.changed).toEqual(["a"]);
  });

  it("never touches IDLE, MATCHED or ENDED connections", () => {
    let state = withConnections("idle", "x", "y", "e1", "e2", "w");
    const ctx = context(T0, { isExcluded: noExclusion });
    state = ok(join(state, "x", ctx)).state;
    state = ok(join(state, "y", ctx)).state; // x–y matched
    state = ok(join(state, "e1", ctx)).state;
    state = ok(join(state, "e2", ctx)).state; // e1–e2 matched…
    state = removeConnection(state, "e2").state; // …then ended (e1 ENDED)
    state = ok(join(state, "w", context(T0))).state;
    const result = expireWaiters(state, T0 + 10 * TIMEOUT) as Applied<Key>;
    expect(result.changed).toEqual(["w"]);
    expect(result.state.records.get("idle")?.state).toBe("IDLE");
    expect(result.state.records.get("x")?.state).toBe("MATCHED");
    expect(result.state.records.get("e1")).toMatchObject({ state: "ENDED" });
    expect(result.state.pairs.size).toBe(1);
  });

  it("an expired waiter may join again and gets a fresh deadline", () => {
    const state = waiting(["a"]);
    const expired = (expireWaiters(state, T0 + TIMEOUT) as Applied<Key>).state;
    const rejoined = ok(join(expired, "a", context(T0 + TIMEOUT + 10)));
    expect(rejoined.state.records.get("a")?.queueExpiresAt).toBe(T0 + 2 * TIMEOUT + 10);
  });
});

describe("expiry races", () => {
  it("expiry vs. match: a waiter past its deadline is never picked, even before the alarm ran", () => {
    let state = withConnections("a", "b");
    state = ok(join(state, "a", context(T0))).state;
    const late = context(T0 + TIMEOUT, { isExcluded: noExclusion });
    const result = ok(join(state, "b", late));
    // b waits instead of matching the expired a.
    expect(result.state.records.get("b")?.state).toBe("WAITING");
    expect(result.state.pairs.size).toBe(0);
    // The alarm then expires a only.
    const expired = expireWaiters(result.state, T0 + TIMEOUT) as Applied<Key>;
    expect(expired.changed).toEqual(["a"]);
    expect(expired.state.queue).toEqual(["b"]);
  });

  it("expiry vs. match: a match one millisecond before the deadline wins, and nothing expires", () => {
    let state = withConnections("a", "b");
    state = ok(join(state, "a", context(T0))).state;
    const matched = ok(join(state, "b", context(T0 + TIMEOUT - 1, { isExcluded: noExclusion })));
    expect(matched.state.records.get("a")?.state).toBe("MATCHED");
    expect(expireWaiters(matched.state, T0 + 10 * TIMEOUT)).toBeNull();
  });

  it("expiry vs. cancel: cancel first → cancelled, the alarm finds nothing", () => {
    const state = waiting(["a"]);
    const cancelled = ok(cancel(state, "a"));
    expect(cancelled.send[0]?.event).toEqual({ v: 7, type: "queue.left", reason: "cancelled" });
    expect(expireWaiters(cancelled.state, T0 + TIMEOUT)).toBeNull();
  });

  it("expiry vs. cancel: expiry first → the crossing cancel is invalid_state", () => {
    const state = waiting(["a"]);
    const expired = (expireWaiters(state, T0 + TIMEOUT) as Applied<Key>).state;
    expect(cancel(expired, "a")).toEqual({ ok: false, code: "invalid_state" });
  });

  it("expiry vs. disconnect: a removed waiter is not expired (nothing is sent to it)", () => {
    const state = removeConnection(waiting(["a", "b"]), "a").state;
    const result = expireWaiters(state, T0 + TIMEOUT) as Applied<Key>;
    expect(result.changed).toEqual(["b"]);
  });

  it("expired waiters no longer count toward queue_full", () => {
    const state = waiting(["a", "b"]);
    const cap = context(T0 + TIMEOUT, { queueMaxLength: 2 });
    let full = withConnections("c");
    full = { ...state, records: new Map([...state.records, ...full.records]) };
    expect(join(full, "c", cap)).toMatchObject({ ok: false, code: "queue_full" });
    const expired = (expireWaiters(full, T0 + TIMEOUT) as Applied<Key>).state;
    expect(ok(join(expired, "c", cap)).state.records.get("c")?.state).toBe("WAITING");
  });

  it("a restored waiter keeps its deadline and expires on time", () => {
    const state = waiting(["a", "b"], 1_000);
    const restored = restore([...state.records].reverse());
    expect(restored.state.queue).toEqual(["a", "b"]);
    expect(restored.state.records.get("b")?.queueExpiresAt).toBe(T0 + 1_000 + TIMEOUT);
    expect(expireWaiters(restored.state, T0 + TIMEOUT)?.changed).toEqual(["a"]);
  });
});

describe("nextDeadline", () => {
  const empty = emptyMatchingState<Key>();

  it("is null without connections", () => {
    expect(nextDeadline([], empty)).toBeNull();
  });

  it("is the earliest session expiry when nobody waits", () => {
    expect(nextDeadline([3_000, 2_000], withConnections("a", "b"))).toBe(2_000);
  });

  it("multiplexes queue and session deadlines: whichever comes first", () => {
    const state = waiting(["a"]); // queue deadline T0 + TIMEOUT
    expect(nextDeadline([T0 + 2 * TIMEOUT], state)).toBe(T0 + TIMEOUT);
    expect(nextDeadline([T0 + 1], state)).toBe(T0 + 1);
  });

  it("moves to the next earliest once the first deadline is handled", () => {
    const sessions = [T0 + 100 * TIMEOUT];
    const state = waiting(["a", "b"], 1_000);
    expect(nextDeadline(sessions, state)).toBe(T0 + TIMEOUT);
    const after = (expireWaiters(state, T0 + TIMEOUT) as Applied<Key>).state;
    expect(nextDeadline(sessions, after)).toBe(T0 + 1_000 + TIMEOUT);
    const none = (expireWaiters(after, T0 + 1_000 + TIMEOUT) as Applied<Key>).state;
    expect(nextDeadline(sessions, none)).toBe(T0 + 100 * TIMEOUT);
  });

  it("returns a deadline in the past as is (the alarm fires at once)", () => {
    expect(nextDeadline([5], empty)).toBe(5);
  });

  it("only counts deadlines expireWaiters would clear, so a run never leaves its own deadline due", () => {
    // A record that claims a queue deadline but is not in the queue (an inconsistency) is ignored by
    // both: otherwise the alarm would be armed for a deadline no run can clear.
    const state = waiting(["a"]);
    const record = state.records.get("a");
    const stray: MatchingState<Key> = { ...state, queue: [] };
    expect(record?.queueExpiresAt).toBe(T0 + TIMEOUT);
    expect(earliestQueueExpiry(stray)).toBeNull();
    expect(expireWaiters(stray, T0 + TIMEOUT)).toBeNull();
    expect(nextDeadline([T0 + 100 * TIMEOUT], stray)).toBe(T0 + 100 * TIMEOUT);
    // And after any run, nothing left is due at that time.
    const many = waiting(["w1", "w2", "w3"], 500);
    const now = T0 + TIMEOUT + 600;
    const after = (expireWaiters(many, now) as Applied<Key>).state;
    expect(nextDeadline([now + 1], after) as number).toBeGreaterThan(now);
  });
});

// Timed chat (TIMER-02, docs/protocol.md §11): the end of a chat on the pure engine.

const DURATION = 300_000;
const EXPIRED = (matchId: string) => ({ v: 7, type: "chat.ended", matchId, reason: "expired" });

/** `a` and `b` paired at `at`; returns the state and the match id. */
function chatting(
  at = T0,
  keys: [Key, Key] = ["a", "b"],
): { state: MatchingState<Key>; matchId: string } {
  const pairing = { isExcluded: noExclusion, chatDurationMs: DURATION };
  let state = withConnections(...keys);
  state = ok(join(state, keys[0], context(at, pairing))).state;
  const result = ok(join(state, keys[1], context(at, pairing)));
  const [matchId] = [...result.state.pairs.keys()];
  return { state: result.state, matchId: matchId as string };
}

describe("expireChats", () => {
  it("sets the same endsAt = now + chatDurationMs on both sides and keeps the records consistent", () => {
    const { state } = chatting();
    for (const key of ["a", "b"]) {
      const record = state.records.get(key);
      expect(record?.endsAt).toBe(T0 + DURATION);
      expect(isConsistentRecord(record as never)).toBe(true);
    }
    expect(earliestChatEnd(state)).toBe(T0 + DURATION);
  });

  it("does nothing before endsAt and ends both sides with expired at endsAt exactly", () => {
    const { state, matchId } = chatting();
    expect(expireChats(state, T0 + DURATION - 1)).toBeNull();
    const result = expireChats(state, T0 + DURATION);
    expect(result?.send).toEqual([
      { to: "a", event: EXPIRED(matchId) },
      { to: "b", event: EXPIRED(matchId) },
    ]);
    expect(result?.changed).toEqual(["a", "b"]);
    expect(result?.state.pairs.size).toBe(0);
    for (const key of ["a", "b"]) {
      const record = result?.state.records.get(key);
      expect(record).toMatchObject({ state: "ENDED", lastMatchId: matchId, endsAt: null });
      expect(isConsistentRecord(record as never)).toBe(true);
    }
    expect(earliestChatEnd(result?.state as MatchingState<Key>)).toBeNull();
  });

  it("is idempotent: a repeated or late run ends nothing more", () => {
    const { state } = chatting();
    const once = expireChats(state, T0 + DURATION) as Applied<Key>;
    expect(expireChats(once.state, T0 + 10 * DURATION)).toBeNull();
  });

  it("ends only the pairs that are due, in one run for all of them", () => {
    let state = withConnections("a", "b", "c", "d", "e", "f");
    const pairing = {
      isExcluded: noExclusion,
      chatDurationMs: DURATION,
      newMatchId: sequentialIds(),
    };
    for (const [key, at] of [
      ["a", T0],
      ["b", T0],
      ["c", T0 + 10],
      ["d", T0 + 10],
      ["e", T0 + 1_000],
      ["f", T0 + 1_000],
    ] as const) {
      state = ok(join(state, key, context(at, pairing))).state;
    }
    expect(earliestChatEnd(state)).toBe(T0 + DURATION);
    const result = expireChats(state, T0 + DURATION + 10) as Applied<Key>;
    expect([...result.changed].sort()).toEqual(["a", "b", "c", "d"]);
    expect(result.state.pairs.size).toBe(1);
    expect(earliestChatEnd(result.state)).toBe(T0 + 1_000 + DURATION);
  });

  it("never ends a chat that already ended another way", () => {
    const { state, matchId } = chatting();
    const left = leave(state, "a", matchId);
    if (!left.ok) throw new Error("leave rejected");
    expect(expireChats(left.state, T0 + DURATION)).toBeNull();
  });
});

describe("nextDeadline with chats", () => {
  it("includes the earliest chat end", () => {
    const { state } = chatting();
    expect(nextDeadline([T0 + 2 * DURATION], state)).toBe(T0 + DURATION);
    expect(nextDeadline([T0 + 1], state)).toBe(T0 + 1);
  });
});

describe("restore with chats", () => {
  it("keeps a pair with the same endsAt and ends one whose sides disagree", () => {
    const { state, matchId } = chatting();
    const kept = restore([...state.records]);
    expect(kept.state.pairs.get(matchId)).toEqual(["a", "b"]);
    expect(earliestChatEnd(kept.state)).toBe(T0 + DURATION);

    const a = state.records.get("a");
    const b = state.records.get("b");
    if (!a || !b) throw new Error("no records");
    const broken = restore<Key>([
      ["a", a],
      ["b", { ...b, endsAt: T0 + DURATION + 1 }],
    ]);
    expect(broken.state.pairs.size).toBe(0);
    expect(broken.state.records.get("a")?.state).toBe("ENDED");
  });

  it("treats a MATCHED record without endsAt, or another state with one, as inconsistent", () => {
    const { state } = chatting();
    const a = state.records.get("a");
    if (!a) throw new Error("no record");
    expect(isConsistentRecord({ ...a, endsAt: null })).toBe(false);
    const idle = withConnections("x").records.get("x");
    if (!idle) throw new Error("no record");
    expect(isConsistentRecord({ ...idle, endsAt: T0 })).toBe(false);
  });
});
