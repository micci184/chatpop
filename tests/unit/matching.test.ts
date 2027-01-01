import { describe, expect, it } from "vitest";
import {
  type Applied,
  addConnection,
  cancel,
  emptyMatchingState,
  idleRecord,
  isConsistentRecord,
  type JoinContext,
  join,
  leave,
  type MatchingState,
  type MatchRecord,
  newMatchId,
  nextPreferenceEnd,
  noCooldown,
  noExclusion,
  pairOverdue,
  removeConnection,
  restore,
  secureRandomIndex,
  type Transition,
} from "../../src/server/matching";
import { PROTOCOL_VERSION } from "../../src/shared/protocol";
import type { MatchLocale } from "../../src/shared/schemas";
import { MatchIdSchema } from "../../src/shared/schemas";

type Key = string;

const NOW = 1_000_000;
const TIMEOUT = 300_000;

/** Deterministic match ids that still satisfy MatchIdSchema. */
function sequentialIds(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

/** A small deterministic PRNG (LCG) for randomized but reproducible tests. */
function seededIndex(seed: number): (n: number) => number {
  let x = seed >>> 0;
  return (n) => {
    x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0;
    return x % n;
  };
}

/** A small deterministic string hash (FNV-1a) for seeded exclusion predicates. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

function context(overrides: Partial<JoinContext<Key>> = {}): JoinContext<Key> {
  return {
    now: NOW,
    queueTimeoutMs: TIMEOUT,
    queueMaxLength: 100,
    queueFullRetryAfterMs: 10_000,
    opensInMs: 0,
    localePreferenceMs: 10_000,
    randomIndex: () => 0,
    newMatchId: sequentialIds(),
    isExcluded: noExclusion,
    requeueCooldownMs: noCooldown,
    isAvailable: () => true,
    ...overrides,
  };
}

const sid = (key: Key) => `session-${key}`;

/** A state with IDLE connections whose session id is derived from the key. */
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

function record(state: MatchingState<Key>, key: Key): MatchRecord {
  const found = state.records.get(key);
  if (!found) throw new Error(`no record for ${key}`);
  return found;
}

/** Join every key in order with one shared context; returns the final state. */
function joinAll(state: MatchingState<Key>, keys: Key[], ctx = context()): MatchingState<Key> {
  return keys.reduce((current, key) => ok(join(current, key, ctx)).state, state);
}

/**
 * The structural invariants every reachable state must satisfy, as plain checks returning the first
 * problem (or null). Kept free of `expect` calls so the fuzz test can run it after every step cheaply.
 */
function consistencyProblem(state: MatchingState<Key>): string | null {
  const queued = new Set(state.queue);
  if (queued.size !== state.queue.length) return "duplicate queue entry";
  for (const key of state.queue) {
    if (state.records.get(key)?.state !== "WAITING") return `queued ${key} is not WAITING`;
  }
  const paired = new Set<Key>();
  for (const [matchId, [a, b]] of state.pairs) {
    const ra = state.records.get(a);
    const rb = state.records.get(b);
    if (a === b || !ra || !rb) return `pair ${matchId} is malformed`;
    if (ra.sessionId === rb.sessionId) return `pair ${matchId} is a self-match`;
    if (ra.state !== "MATCHED" || rb.state !== "MATCHED") return `pair ${matchId} not MATCHED`;
    if (ra.matchId !== matchId || rb.matchId !== matchId) return `pair ${matchId} id mismatch`;
    if (ra.partnerSessionId !== rb.sessionId || rb.partnerSessionId !== ra.sessionId) {
      return `pair ${matchId} partners do not name each other`;
    }
    if (paired.has(a) || paired.has(b)) return `double match in ${matchId}`;
    paired.add(a);
    paired.add(b);
  }
  for (const [key, r] of state.records) {
    if (!isConsistentRecord(r)) return `record ${key} is inconsistent`;
    if (r.state === "WAITING" && !queued.has(key)) return `WAITING ${key} is not queued`;
    if (r.state === "MATCHED" && !paired.has(key)) return `MATCHED ${key} has no pair`;
  }
  return null;
}

function expectConsistent(state: MatchingState<Key>): void {
  expect(consistencyProblem(state)).toBeNull();
}

describe("connections", () => {
  it("start IDLE with only a session id, no profile and no other attributes", () => {
    const state = withConnections("a");
    expect(record(state, "a")).toEqual(idleRecord(sid("a")));
    expect(Object.keys(record(state, "a")).sort()).toEqual([
      "lastMatchId",
      "lastPartnerSessionId",
      "locale",
      "matchId",
      "partnerSessionId",
      "previousPartnerSessionId",
      "profile",
      "queueExpiresAt",
      "sessionId",
      "state",
      "waitingSince",
    ]);
  });

  it("cannot be registered twice", () => {
    expect(() => addConnection(withConnections("a"), "a", sid("a"))).toThrow();
  });
});

describe("queue.join", () => {
  it("puts a lone joiner in the queue and answers queue.waiting with the expiry", () => {
    const result = ok(join(withConnections("a"), "a", context()));
    expect(result.changed).toEqual(["a"]);
    expect(result.send).toEqual([
      { to: "a", event: { v: PROTOCOL_VERSION, type: "queue.waiting", expiresAt: NOW + TIMEOUT } },
    ]);
    expect(record(result.state, "a")).toEqual({
      ...idleRecord(sid("a")),
      state: "WAITING",
      waitingSince: NOW,
      queueExpiresAt: NOW + TIMEOUT,
      profile: {},
    });
    expect(result.state.queue).toEqual(["a"]);
    expectConsistent(result.state);
  });

  it("pairs two joiners: both get match.found with the same matchId in one transition", () => {
    const waiting = ok(join(withConnections("a", "b"), "a", context())).state;
    const result = ok(join(waiting, "b", context({ newMatchId: () => "match-1" })));

    expect(result.changed).toEqual(["b", "a"]);
    expect(result.send).toEqual([
      { to: "b", event: { v: PROTOCOL_VERSION, type: "queue.waiting", expiresAt: NOW + TIMEOUT } },
      {
        to: "b",
        event: { v: PROTOCOL_VERSION, type: "match.found", matchId: "match-1", partner: {} },
      },
      {
        to: "a",
        event: { v: PROTOCOL_VERSION, type: "match.found", matchId: "match-1", partner: {} },
      },
    ]);
    expect(result.state.queue).toEqual([]);
    expect(result.state.pairs.get("match-1")).toEqual(["a", "b"]);
    expect(record(result.state, "a")).toMatchObject({
      state: "MATCHED",
      matchId: "match-1",
      partnerSessionId: sid("b"),
      waitingSince: null,
      queueExpiresAt: null,
    });
    expect(record(result.state, "b")).toMatchObject({
      state: "MATCHED",
      matchId: "match-1",
      partnerSessionId: sid("a"),
    });
    expectConsistent(result.state);
  });

  it("leaves the third of three joiners waiting", () => {
    const state = joinAll(withConnections("a", "b", "c"), ["a", "b", "c"]);
    expect(state.pairs.size).toBe(1);
    expect(state.queue).toEqual(["c"]);
    expectConsistent(state);
  });

  it("never double-matches under interleaved joins, cancels, closes and exclusions", () => {
    let longestQueue = 0;
    // 25 seeds × 400 steps over 40 connections reach multi-waiter queues and exclusions. Invariants
    // are checked with plain code (`consistencyProblem`), not per-item `expect`, which keeps this ~0.1 s.
    for (let seed = 1; seed <= 25; seed++) {
      const keys = Array.from({ length: 40 }, (_, i) => `k${i}`);
      const pick = seededIndex(seed);
      // A seeded, one-directional exclusion over roughly a third of the ordered session pairs, so
      // several waiters build up and selection runs over more than one candidate.
      const isExcluded = (s: string, o: string) => (hash(`${s}|${o}`) + seed) % 3 === 0;
      // Connections whose socket is closing: still registered, but never available.
      const closing = new Set<Key>();
      const ctx = context({
        randomIndex: pick,
        newMatchId,
        isExcluded,
        isAvailable: (key) => !closing.has(key),
      });
      let state = withConnections(...keys);
      const found = new Map<string, Key[]>();
      for (let step = 0; step < 400; step++) {
        const key = keys[pick(keys.length)] as Key;
        const action = pick(6);
        if (action === 5 && !closing.has(key)) {
          closing.add(key);
        } else if (action >= 4) {
          // The close event arrives: the connection is removed and the session reconnects.
          closing.delete(key);
          state = removeConnection(state, key).state;
          const fresh = `${key}-${step}`;
          state = addConnection(state, fresh, sid(fresh));
          keys[keys.indexOf(key)] = fresh;
        } else if (!closing.has(key)) {
          const result = action === 3 ? cancel(state, key) : join(state, key, ctx);
          if (result.ok) {
            state = result.state;
            for (const { to, event } of result.send) {
              if (event.type === "match.found") {
                if (closing.has(to)) throw new Error(`seed ${seed}: matched a closing connection`);
                found.set(event.matchId, [...(found.get(event.matchId) ?? []), to]);
              }
            }
          }
        }
        longestQueue = Math.max(longestQueue, state.queue.length);
        const problem = consistencyProblem(state);
        if (problem !== null) throw new Error(`seed ${seed}, step ${step}: ${problem}`);
      }
      // Every match id went to exactly two distinct connections, once each, never excluded.
      expect(found.size).toBeGreaterThan(0);
      for (const recipients of found.values()) {
        expect(recipients).toHaveLength(2);
        const [a, b] = recipients.map((key) => sid(key));
        expect(a).not.toBe(b);
        expect(isExcluded(a as string, b as string) || isExcluded(b as string, a as string)).toBe(
          false,
        );
      }
    }
    expect(longestQueue).toBeGreaterThan(2);
  });

  it("rejects a second join while WAITING (invalid_state) without changing anything", () => {
    const state = ok(join(withConnections("a"), "a", context())).state;
    expect(join(state, "a", context())).toEqual({ ok: false, code: "invalid_state" });
  });

  it("rejects a join while MATCHED and for an unknown connection", () => {
    const state = joinAll(withConnections("a", "b"), ["a", "b"]);
    expect(join(state, "a", context())).toEqual({ ok: false, code: "invalid_state" });
    expect(join(state, "zz", context())).toEqual({ ok: false, code: "invalid_state" });
  });

  it("allows a join from ENDED and clears the previous match", () => {
    let state = joinAll(withConnections("a", "b", "c"), ["a", "b"]);
    state = removeConnection(state, "b").state;
    expect(record(state, "a")).toMatchObject({ state: "ENDED", lastPartnerSessionId: sid("b") });

    const result = ok(join(state, "a", context()));
    expect(record(result.state, "a")).toMatchObject({
      state: "WAITING",
      lastMatchId: null,
      lastPartnerSessionId: null,
    });
    expectConsistent(result.state);
  });

  it("never pairs a connection with another connection of its own session", () => {
    let state = addConnection(withConnections("old"), "new", sid("old"));
    state = joinAll(state, ["old", "new"]);
    expect(state.pairs.size).toBe(0);
    expect(state.queue).toEqual(["old", "new"]);
    expectConsistent(state);
  });

  it("picks the partner uniformly from the eligible waiting connections via randomIndex", () => {
    const base = joinAll(withConnections("a", "b", "c", "x"), ["a", "b", "c"], {
      ...context(),
      isExcluded: () => true,
    });
    expect(base.queue).toEqual(["a", "b", "c"]);

    const asked: number[] = [];
    const result = ok(
      join(
        base,
        "x",
        context({
          isExcluded: (s, o) => s === sid("b") || o === sid("b"),
          randomIndex: (n) => {
            asked.push(n);
            return 1;
          },
        }),
      ),
    );
    // Eligible: a and c (b is excluded); index 1 is c.
    expect(asked).toEqual([2]);
    expect(record(result.state, "c").partnerSessionId).toBe(sid("x"));
    expect(result.state.queue).toEqual(["a", "b"]);
  });

  it("never picks a waiter whose connection is unavailable (closing)", () => {
    const state = joinAll(withConnections("a", "b", "c"), ["a", "b"], {
      ...context(),
      isExcluded: () => true,
    });
    const asked: Key[] = [];
    const isAvailable = (key: Key) => {
      asked.push(key);
      return key !== "a";
    };
    const result = ok(join(state, "c", context({ isAvailable })));
    expect(asked).toContain("a");
    expect(asked).not.toContain("c");
    expect(record(result.state, "b").partnerSessionId).toBe(sid("c"));
    // The closing waiter is left for its close event to remove.
    expect(result.state.queue).toEqual(["a"]);
    expect(result.send.map(({ to }) => to)).not.toContain("a");

    const none = ok(join(state, "c", context({ isAvailable: () => false })));
    expect(none.state.pairs.size).toBe(0);
    expect(none.state.queue).toEqual(["a", "b", "c"]);
  });

  it("never picks a waiter past its queueExpiresAt (removal itself is I-12)", () => {
    const state = ok(join(withConnections("a", "b"), "a", context())).state;
    const late = ok(join(state, "b", context({ now: NOW + TIMEOUT })));
    expect(late.state.pairs.size).toBe(0);
    expect(late.state.queue).toEqual(["a", "b"]);
    const inTime = ok(join(state, "b", context({ now: NOW + TIMEOUT - 1 })));
    expect(inTime.state.pairs.size).toBe(1);
  });

  it("throws if randomIndex returns an index out of range", () => {
    const state = ok(join(withConnections("a", "b"), "a", context())).state;
    for (const bad of [-1, 1, 0.5, Number.NaN]) {
      expect(() => join(state, "b", context({ randomIndex: () => bad }))).toThrow(RangeError);
    }
  });

  it("refuses to reuse a live matchId", () => {
    const state = joinAll(withConnections("a", "b", "c", "d"), ["a", "b", "c"], {
      ...context(),
      newMatchId: () => "same",
    });
    expect(() => join(state, "d", context({ newMatchId: () => "same" }))).toThrow(/collision/);
  });

  it("issues unguessable UUID v4 match ids by default", () => {
    const ids = Array.from({ length: 50 }, () => newMatchId());
    for (const id of ids) expect(MatchIdSchema.safeParse(id).success).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("exclusion hook (I-21)", () => {
  it("excludes nothing by default", () => {
    expect(noExclusion("a", "b")).toBe(false);
  });

  it.each([
    [
      "the joiner excludes the candidate",
      (s: string, o: string) => s === sid("b") && o === sid("a"),
    ],
    [
      "the candidate excludes the joiner",
      (s: string, o: string) => s === sid("a") && o === sid("b"),
    ],
  ])("keeps excluded sessions apart when %s", (_label, isExcluded) => {
    const ctx = context({ isExcluded });
    const state = joinAll(withConnections("a", "b", "c"), ["a", "b"], ctx);
    expect(state.pairs.size).toBe(0);
    expect(state.queue).toEqual(["a", "b"]);

    // A third session is still matched with one of them.
    const next = ok(join(state, "c", ctx)).state;
    expect(next.pairs.size).toBe(1);
    expectConsistent(next);
  });

  it("is asked with session ids only", () => {
    const calls: unknown[][] = [];
    joinAll(withConnections("a", "b"), ["a", "b"], {
      ...context(),
      isExcluded: (...args) => {
        calls.push(args);
        return false;
      },
    });
    expect(calls).toEqual([
      [sid("b"), sid("a")],
      [sid("a"), sid("b")],
    ]);
  });
});

describe("limits", () => {
  it("answers queue_full when queueMaxLength connections already wait", () => {
    const ctx = context({ queueMaxLength: 2, isExcluded: () => true });
    const state = joinAll(withConnections("a", "b", "c"), ["a", "b"], ctx);
    expect(join(state, "c", ctx)).toEqual({ ok: false, code: "queue_full", retryAfterMs: 10_000 });
  });

  it("still pairs a joiner while the queue is full, since it does not grow the queue", () => {
    const state = joinAll(withConnections("a", "b", "c"), ["a"], context({ queueMaxLength: 1 }));
    expect(join(state, "c", context({ queueMaxLength: 1, isExcluded: () => true }))).toEqual({
      ok: false,
      code: "queue_full",
      retryAfterMs: 10_000,
    });
    const result = ok(join(state, "b", context({ queueMaxLength: 1 })));
    expect(result.state.pairs.size).toBe(1);
    expect(result.state.queue).toEqual([]);
  });

  it("answers closed outside the opening hours (HOURS-01), after the state and before the cooldown", () => {
    const closed = context({ opensInMs: 7_200_000, requeueCooldownMs: () => 1_500 });
    expect(join(withConnections("a"), "a", closed)).toEqual({
      ok: false,
      code: "closed",
      retryAfterMs: 7_200_000,
    });
    // A connection that is already waiting is answered for its state, whatever the hours.
    const waiting = joinAll(withConnections("a"), ["a"], context());
    expect(join(waiting, "a", closed)).toEqual({ ok: false, code: "invalid_state" });
  });

  it("checks the requeue cooldown hook (I-20) after the state and before the queue cap", () => {
    const cooling = context({ requeueCooldownMs: () => 1_500, queueMaxLength: 0 });
    expect(join(withConnections("a"), "a", cooling)).toEqual({
      ok: false,
      code: "rate_limited",
      retryAfterMs: 1_500,
    });
    const waiting = ok(join(withConnections("a"), "a", context())).state;
    expect(join(waiting, "a", cooling)).toEqual({ ok: false, code: "invalid_state" });
    expect(noCooldown("a", NOW)).toBe(0);
  });

  it("passes the session id and server time to the cooldown hook", () => {
    const calls: unknown[][] = [];
    join(withConnections("a"), "a", {
      ...context(),
      requeueCooldownMs: (...args) => {
        calls.push(args);
        return 0;
      },
    });
    expect(calls).toEqual([[sid("a"), NOW]]);
  });
});

describe("queue.cancel", () => {
  it("returns a waiting connection to IDLE with queue.left{cancelled}", () => {
    const state = ok(join(withConnections("a", "b"), "a", context())).state;
    const result = ok(cancel(state, "a"));
    expect(result.send).toEqual([
      { to: "a", event: { v: PROTOCOL_VERSION, type: "queue.left", reason: "cancelled" } },
    ]);
    expect(record(result.state, "a")).toEqual(idleRecord(sid("a")));
    expect(result.state.queue).toEqual([]);

    // A cancelled connection is no longer a candidate.
    const next = ok(join(result.state, "b", context())).state;
    expect(next.pairs.size).toBe(0);
    expect(next.queue).toEqual(["b"]);
  });

  it("rejects a cancel in IDLE, a second cancel and an unknown connection", () => {
    const state = withConnections("a");
    expect(cancel(state, "a")).toEqual({ ok: false, code: "invalid_state" });
    const cancelled = ok(cancel(ok(join(state, "a", context())).state, "a")).state;
    expect(cancel(cancelled, "a")).toEqual({ ok: false, code: "invalid_state" });
    expect(cancel(state, "zz")).toEqual({ ok: false, code: "invalid_state" });
  });

  it("rejects a cancel that crosses match.found (the connection is MATCHED)", () => {
    const state = joinAll(withConnections("a", "b"), ["a", "b"]);
    expect(cancel(state, "a")).toEqual({ ok: false, code: "invalid_state" });
    expect(cancel(state, "b")).toEqual({ ok: false, code: "invalid_state" });
    expectConsistent(state);
  });
});

describe("removeConnection", () => {
  it("drops a waiting connection from the queue", () => {
    const state = ok(join(withConnections("a", "b"), "a", context())).state;
    const result = removeConnection(state, "a");
    expect(result.send).toEqual([]);
    expect(result.state.records.has("a")).toBe(false);
    expect(result.state.queue).toEqual([]);
    expect(ok(join(result.state, "b", context())).state.pairs.size).toBe(0);
  });

  it("ends a chat: the partner becomes ENDED with partner_disconnected and keeps the last match", () => {
    const state = joinAll(withConnections("a", "b"), ["a", "b"], {
      ...context(),
      newMatchId: () => "match-1",
    });
    const result = removeConnection(state, "b");
    expect(result.changed).toEqual(["a"]);
    expect(result.send).toEqual([
      {
        to: "a",
        event: {
          v: PROTOCOL_VERSION,
          type: "chat.ended",
          matchId: "match-1",
          reason: "partner_disconnected",
        },
      },
    ]);
    expect(record(result.state, "a")).toEqual({
      ...idleRecord(sid("a")),
      state: "ENDED",
      lastMatchId: "match-1",
      lastPartnerSessionId: sid("b"),
    });
    expect(result.state.pairs.size).toBe(0);
    expectConsistent(result.state);
  });

  it("is a no-op for unknown, IDLE or already removed connections", () => {
    const state = withConnections("a");
    expect(removeConnection(state, "zz")).toEqual({ ok: true, state, changed: [], send: [] });
    const removed = removeConnection(state, "a").state;
    expect(removed.records.size).toBe(0);
    expect(removeConnection(removed, "a").send).toEqual([]);
  });

  it("acts per connection: removing an old connection leaves the session's new one alone", () => {
    let state = joinAll(withConnections("old", "b"), ["old", "b"]);
    state = addConnection(state, "new", sid("old"));
    const result = removeConnection(state, "old");
    expect(record(result.state, "new")).toEqual(idleRecord(sid("old")));
    expect(record(result.state, "b").state).toBe("ENDED");
    expect(result.send.map(({ to }) => to)).toEqual(["b"]);
  });
});

describe("profile (top-screen form)", () => {
  it("hands each side the other's profile in match.found and keeps none after matching", () => {
    const pa = { nickname: "そら", ageGroup: "20s", region: "JP" } as const;
    const pb = { region: "US" } as const;
    const waiting = ok(join(withConnections("a", "b"), "a", context(), pa)).state;
    expect(record(waiting, "a").profile).toEqual(pa);
    const result = ok(join(waiting, "b", context({ newMatchId: () => "m" }), pb));
    expect(result.send).toContainEqual({
      to: "b",
      event: { v: PROTOCOL_VERSION, type: "match.found", matchId: "m", partner: pa },
    });
    expect(result.send).toContainEqual({
      to: "a",
      event: { v: PROTOCOL_VERSION, type: "match.found", matchId: "m", partner: pb },
    });
    expect(record(result.state, "a").profile).toBeNull();
    expect(record(result.state, "b").profile).toBeNull();
  });

  it("keeps the display language while waiting only, and never sends it to anyone", () => {
    const waiting = ok(join(withConnections("a", "b"), "a", context(), {}, "ko")).state;
    expect(record(waiting, "a").locale).toBe("ko");
    const result = ok(join(waiting, "b", context({ now: NOW + 10_000 }), {}, "ja"));
    expect(record(result.state, "a").locale).toBeNull();
    expect(record(result.state, "b").locale).toBeNull();
    expect(JSON.stringify(result.send)).not.toMatch(/"ko"|"ja"|locale/);
    const cancelled = ok(
      cancel(ok(join(withConnections("c"), "c", context(), {}, "en")).state, "c"),
    );
    expect(record(cancelled.state, "c").locale).toBeNull();
  });

  it("drops the profile when the wait is cancelled", () => {
    const waiting = ok(join(withConnections("a"), "a", context(), { nickname: "x" })).state;
    expect(record(ok(cancel(waiting, "a")).state, "a").profile).toBeNull();
  });
});

/** Records the pool size `randomIndex` was asked for, then returns `pick`. */
function drawn(sizes: number[], n: number, pick: number): number {
  sizes.push(n);
  return pick;
}

describe("display-language preference (MATCH-01)", () => {
  /** Joins `keys` one by one at the given times, each with its locale; nobody is paired (no candidates). */
  function waitersAt(entries: readonly (readonly [Key, MatchLocale | null, number])[], extra: Key) {
    let state = withConnections(...entries.map(([key]) => key), extra);
    for (const [key, locale, at] of entries) {
      // Each waiter joins alone: the others are excluded until everyone waits.
      state = ok(
        join(state, key, context({ now: at, isAvailable: () => false }), {}, locale),
      ).state;
    }
    return state;
  }

  it("prefers a waiter with the same display language", () => {
    const state = waitersAt(
      [
        ["a", "en", NOW],
        ["b", "ja", NOW],
        ["c", "en", NOW],
      ],
      "d",
    );
    const seen = new Set<Key>();
    for (let i = 0; i < 3; i++) {
      const result = ok(join(state, "d", context({ randomIndex: () => i % 1 }), {}, "ja"));
      seen.add([...result.state.pairs.values()][0]?.[0] as Key);
    }
    expect([...seen]).toEqual(["b"]);
  });

  it("picks at random within the same language, or among waiters with no language", () => {
    const state = waitersAt(
      [
        ["a", "ja", NOW],
        ["b", null, NOW],
        ["c", "ja", NOW],
      ],
      "d",
    );
    const sizes: number[] = [];
    ok(join(state, "d", context({ randomIndex: (n) => drawn(sizes, n, n - 1) }), {}, "ja"));
    expect(sizes).toEqual([2]);
    sizes.length = 0;
    const toUnknown = ok(
      join(state, "d", context({ randomIndex: (n) => drawn(sizes, n, 0) }), {}, "ko"),
    );
    expect(sizes).toEqual([1]);
    expect([...toUnknown.state.pairs.values()]).toEqual([["b", "d"]]);
    sizes.length = 0;
    // A joiner with no language takes anyone.
    ok(join(state, "d", context({ randomIndex: (n) => drawn(sizes, n, 0) })));
    expect(sizes).toEqual([3]);
  });

  it("waits apart from waiters of another language until a preference window ends", () => {
    const state = waitersAt([["a", "en", NOW]], "b");
    const result = ok(join(state, "b", context({ now: NOW + 9_999 }), {}, "ja"));
    expect(result.state.queue).toEqual(["a", "b"]);
    expect(result.send).toEqual([
      {
        to: "b",
        event: { v: PROTOCOL_VERSION, type: "queue.waiting", expiresAt: NOW + 9_999 + TIMEOUT },
      },
    ]);
    expect(nextPreferenceEnd(result.state, NOW + 9_999, 10_000)).toBe(NOW + 10_000);
    // Nothing is due yet; at the end of a's window the two are paired.
    expect(pairOverdue(result.state, NOW + 9_999, () => context())).toBeNull();
    const paired = pairOverdue(result.state, NOW + 10_000, () => context({ now: NOW + 10_000 }));
    expect(paired?.state.queue).toEqual([]);
    expect(paired?.send.map(({ to, event }) => [to, event.type])).toEqual([
      ["b", "match.found"],
      ["a", "match.found"],
    ]);
    expect(nextPreferenceEnd(result.state, NOW + 10_000, 10_000)).toBe(NOW + 9_999 + 10_000);
    // A lone waiter needs no alarm for its window.
    expect(nextPreferenceEnd(state, NOW, 10_000)).toBeNull();
  });

  it("never pairs excluded or expired waiters when a window ends", () => {
    const state = waitersAt(
      [
        ["a", "en", NOW],
        ["b", "ja", NOW],
      ],
      "c",
    );
    expect(
      pairOverdue(state, NOW + 10_000, () =>
        context({ now: NOW + 10_000, isExcluded: () => true }),
      ),
    ).toBeNull();
    expect(pairOverdue(state, NOW + TIMEOUT, () => context({ now: NOW + TIMEOUT }))).toBeNull();
  });

  it("serves anyone who has waited the preference window first, whatever the language", () => {
    const state = waitersAt(
      [
        ["a", "en", NOW - 10_000],
        ["b", "ja", NOW - 9_999],
      ],
      "c",
    );
    const result = ok(join(state, "c", context(), {}, "ja"));
    expect([...result.state.pairs.values()]).toEqual([["a", "c"]]);
  });

  it("is plain random with the window at 0", () => {
    const state = waitersAt(
      [
        ["a", "en", NOW],
        ["b", "ja", NOW],
      ],
      "c",
    );
    const sizes: number[] = [];
    ok(
      join(
        state,
        "c",
        context({ localePreferenceMs: 0, randomIndex: (n) => drawn(sizes, n, 0) }),
        {},
        "ja",
      ),
    );
    expect(sizes).toEqual([2]);
  });

  it("never starves a minority language beyond the window (simulation)", () => {
    // One "ko" waiter among a steady stream of "ja" joiners and waiters, 1 s apart.
    let state = withConnections(...Array.from({ length: 80 }, (_, i) => `j${i}`), "k");
    state = ok(join(state, "k", context({ now: NOW }), {}, "ko")).state;
    let pairedAt: number | null = null;
    const ids = sequentialIds();
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let i = 0; i < 80 && pairedAt === null; i++) {
      const now = NOW + i * 1_000;
      state = ok(
        join(state, `j${i}`, context({ now, randomIndex: random, newMatchId: ids }), {}, "ja"),
      ).state;
      if (record(state, "k").state === "MATCHED") pairedAt = now;
    }
    expect(pairedAt).not.toBeNull();
    expect((pairedAt as number) - NOW).toBeLessThanOrEqual(10_000 + 1_000);
  });
});

describe("restore", () => {
  const waitingRecord = (key: Key, since: number): MatchRecord => ({
    ...idleRecord(sid(key)),
    state: "WAITING",
    waitingSince: since,
    queueExpiresAt: since + TIMEOUT,
  });
  const matched = (key: Key, matchId: string, partner: Key): MatchRecord => ({
    ...idleRecord(sid(key)),
    state: "MATCHED",
    matchId,
    partnerSessionId: sid(partner),
  });

  it("round-trips a state built by transitions", () => {
    const state = joinAll(withConnections("a", "b", "c", "d"), ["a", "b", "c"]);
    const restored = restore(state.records);
    expect(restored.invalid).toEqual([]);
    expect(restored.send).toEqual([]);
    expect(restored.state).toEqual(state);
  });

  it("orders the queue by waitingSince and keeps consistent pairs", () => {
    const restored = restore<Key>([
      ["late", waitingRecord("late", NOW - 10)],
      ["a", matched("a", "m1", "b")],
      ["early", waitingRecord("early", NOW - 30)],
      ["b", matched("b", "m1", "a")],
      ["idle", idleRecord(sid("idle"))],
    ]);
    expect(restored.state.queue).toEqual(["early", "late"]);
    expect([...restored.state.pairs]).toEqual([["m1", ["a", "b"]]]);
    expect(restored.send).toEqual([]);
    expectConsistent(restored.state);

    // The restored queue works: the earliest waiter is eligible and paired.
    const next = ok(join(restored.state, "idle", context())).state;
    expect(record(next, "early").partnerSessionId).toBe(sid("idle"));
  });

  it.each([
    ["a side is missing", [["a", matched("a", "m1", "b")]]],
    [
      "the partners do not name each other",
      [
        ["a", matched("a", "m1", "b")],
        ["c", matched("c", "m1", "x")],
      ],
    ],
    [
      "more than two connections share the match",
      [
        ["a", matched("a", "m1", "b")],
        ["b", matched("b", "m1", "a")],
        ["c", matched("c", "m1", "a")],
      ],
    ],
  ] as [string, [Key, MatchRecord][]][])("ends every side of a pair when %s", (_label, entries) => {
    const restored = restore<Key>(entries);
    expect(restored.state.pairs.size).toBe(0);
    for (const [key, original] of entries) {
      expect(record(restored.state, key)).toEqual({
        ...idleRecord(original.sessionId),
        state: "ENDED",
        lastMatchId: "m1",
        lastPartnerSessionId: original.partnerSessionId,
      });
    }
    expect(restored.changed).toEqual(entries.map(([key]) => key));
    expect(restored.send).toEqual(
      entries.map(([key]) => ({
        to: key,
        event: {
          v: PROTOCOL_VERSION,
          type: "chat.ended",
          matchId: "m1",
          reason: "partner_disconnected",
        },
      })),
    );
    expectConsistent(restored.state);
  });

  it("reports inconsistent records as invalid and ends their partner", () => {
    const restored = restore<Key>([
      ["w", { ...waitingRecord("w", 10), queueExpiresAt: null }],
      ["m", { ...matched("m", "m1", "p"), partnerSessionId: null }],
      ["p", matched("p", "m1", "m")],
      ["ok", waitingRecord("ok", 20)],
    ]);
    expect(restored.invalid).toEqual(["w", "m"]);
    expect(restored.state.records.has("w")).toBe(false);
    expect(restored.state.records.has("m")).toBe(false);
    expect(record(restored.state, "p").state).toBe("ENDED");
    expect(restored.state.queue).toEqual(["ok"]);
    expectConsistent(restored.state);
  });

  it.each([
    ["IDLE with a leftover match", { ...idleRecord("s"), matchId: "m1", partnerSessionId: "p" }],
    ["IDLE with queue times", { ...idleRecord("s"), waitingSince: 1, queueExpiresAt: 2 }],
    [
      "IDLE with a last match",
      { ...idleRecord("s"), lastMatchId: "m0", lastPartnerSessionId: "p" },
    ],
    [
      "WAITING with a match",
      { ...idleRecord("s"), state: "WAITING", waitingSince: 1, queueExpiresAt: 2, matchId: "m1" },
    ],
    ["WAITING without an expiry", { ...idleRecord("s"), state: "WAITING", waitingSince: 1 }],
    ["MATCHED without a partner", { ...idleRecord("s"), state: "MATCHED", matchId: "m1" }],
    [
      "MATCHED with queue times",
      {
        ...idleRecord("s"),
        state: "MATCHED",
        matchId: "m1",
        partnerSessionId: "p",
        waitingSince: 1,
        queueExpiresAt: 2,
      },
    ],
    [
      "MATCHED with itself",
      { ...idleRecord("s"), state: "MATCHED", matchId: "m1", partnerSessionId: "s" },
    ],
    ["ENDED without a last match", { ...idleRecord("s"), state: "ENDED" }],
    [
      "ENDED with a current match",
      {
        ...idleRecord("s"),
        state: "ENDED",
        matchId: "m1",
        partnerSessionId: "p",
        lastMatchId: "m0",
        lastPartnerSessionId: "p",
      },
    ],
  ] as [string, MatchRecord][])("treats %s as invalid", (_label, bad) => {
    expect(isConsistentRecord(bad)).toBe(false);
    const restored = restore<Key>([
      ["bad", bad],
      ["fine", idleRecord("other")],
    ]);
    expect(restored.invalid).toEqual(["bad"]);
    expect([...restored.state.records.keys()]).toEqual(["fine"]);
  });

  it("keeps ENDED records with their last match for block / report", () => {
    const ended: MatchRecord = {
      ...idleRecord(sid("e")),
      state: "ENDED",
      lastMatchId: "m0",
      lastPartnerSessionId: sid("gone"),
    };
    const restored = restore<Key>([["e", ended]]);
    expect(record(restored.state, "e")).toEqual(ended);
    expect(restored.send).toEqual([]);
  });
});

describe("secureRandomIndex", () => {
  it("returns integers in range", () => {
    for (const n of [1, 2, 3, 7, 100, 2 ** 31 + 1]) {
      for (let i = 0; i < 200; i++) {
        const value = secureRandomIndex(n);
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(n);
      }
    }
  });

  it("covers every index of a small range", () => {
    const seen = new Set(Array.from({ length: 500 }, () => secureRandomIndex(4)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });

  it.each([0, -1, 1.5, Number.NaN, 2 ** 32 + 1])("rejects the range %s", (n) => {
    expect(() => secureRandomIndex(n)).toThrow(RangeError);
  });
});

describe("previous partner after a chat (UI-08)", () => {
  /** a and b chat, then a leaves ("Next"): both are ENDED with each other as last partner. */
  function afterChat(...others: Key[]): MatchingState<Key> {
    const start = withConnections("a", "b", ...others);
    const chatting = joinAll(start, ["a", "b"]);
    const matchId = record(chatting, "a").matchId as string;
    const left = leave(chatting, "a", matchId);
    if (!("state" in left)) throw new Error("stale match");
    return left.state;
  }

  it("pairs a re-search with someone new when anyone else is eligible", () => {
    // c waits; b (the partner who was left) searches again and meets c, someone new.
    const state = joinAll(afterChat("c"), ["c"]);
    const withB = ok(join(state, "b", context())).state;
    expect(record(withB, "b").partnerSessionId).toBe(sid("c"));
  });

  it("avoids the previous partner in both directions while others wait", () => {
    // The waiting side remembers its previous partner too; a newcomer is not affected.
    const waiting = joinAll(afterChat("c"), ["b"]);
    expect(record(waiting, "b").previousPartnerSessionId).toBe(sid("a"));
    const withC = ok(join(waiting, "c", context())).state;
    expect(record(withC, "c").partnerSessionId).toBe(sid("b"));
  });

  it("prefers the new waiter for the one who pressed Next", () => {
    const state = afterChat("c");
    const both = joinAll(state, ["b"], context());
    // c waits too (kept apart from b here only to build the state); a must draw c, never b.
    const queued = ok(join(both, "c", context({ isExcluded: () => true }))).state;
    expect(queued.queue).toEqual(["b", "c"]);
    const sizes: number[] = [];
    const result = ok(join(queued, "a", context({ randomIndex: (n) => drawn(sizes, n, 0) })));
    expect(sizes).toEqual([1]);
    expect(record(result.state, "a").partnerSessionId).toBe(sid("c"));
    expect(result.state.queue).toEqual(["b"]);
    expectConsistent(result.state);
  });

  it("still pairs the two again when nobody else is eligible", () => {
    const waiting = joinAll(afterChat(), ["b"]);
    const result = ok(join(waiting, "a", context()));
    expect(record(result.state, "a").partnerSessionId).toBe(sid("b"));
    expect(record(result.state, "a").previousPartnerSessionId).toBeNull();
    expectConsistent(result.state);
  });

  it("keeps the avoidance when a window ends (pairOverdue)", () => {
    const waiting = joinAll(afterChat("c"), ["b"]);
    const queued = ok(join(waiting, "c", context({ isExcluded: () => true }), {}, "ja")).state;
    const withA = ok(join(queued, "a", context({ isExcluded: () => true }))).state;
    expect(withA.queue).toEqual(["b", "c", "a"]);
    const paired = pairOverdue(withA, NOW + 10_000, () => context({ now: NOW + 10_000 }));
    // b (oldest, overdue) skips a and takes c; a is left waiting.
    expect(paired?.state.queue).toEqual(["a"]);
    expect(record(paired?.state as MatchingState<Key>, "b").partnerSessionId).toBe(sid("c"));
  });

  it("forgets the previous partner once matched or cancelled", () => {
    const waiting = joinAll(afterChat(), ["a"]);
    expect(record(waiting, "a").previousPartnerSessionId).toBe(sid("b"));
    const cancelled = ok(cancel(waiting, "a")).state;
    expect(record(cancelled, "a").previousPartnerSessionId).toBeNull();
    expectConsistent(cancelled);
  });
});
