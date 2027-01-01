import { describe, expect, it } from "vitest";
import {
  type Applied,
  addConnection,
  emptyMatchingState,
  endChat,
  isConsistentRecord,
  type JoinContext,
  join,
  leave,
  type MatchingState,
  noCooldown,
  noExclusion,
  type Outbound,
  relay,
  removeConnection,
  restore,
  type Transition,
} from "../../src/server/matching";
import { PROTOCOL_VERSION } from "../../src/shared/protocol";

// Chat lifecycle (I-10): every end transition and the races between them, on the pure engine.

type Key = string;

const NOW = 1_000_000;

function sequentialIds(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

function context(overrides: Partial<JoinContext<Key>> = {}): JoinContext<Key> {
  return {
    now: NOW,
    queueTimeoutMs: 300_000,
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

function withConnections(...keys: Key[]): MatchingState<Key> {
  return keys.reduce(
    (state, key) => addConnection(state, key, sid(key)),
    emptyMatchingState<Key>(),
  );
}

function ok<K>(transition: Transition<K> | Applied<K> | { ok: false; code: string }): Applied<K> {
  if (!transition.ok) throw new Error(`rejected: ${transition.code}`);
  return transition;
}

/** `a` and `b` matched with each other (plus any other IDLE connections). */
function matched(...others: Key[]): { state: MatchingState<Key>; matchId: string } {
  const ctx = context();
  let state = withConnections("a", "b", ...others);
  state = ok(join(state, "a", ctx)).state;
  state = ok(join(state, "b", ctx)).state;
  const matchId = state.records.get("a")?.matchId;
  if (!matchId) throw new Error("not matched");
  return { state, matchId };
}

const ended = (matchId: string, reason: string) => ({
  v: PROTOCOL_VERSION,
  type: "chat.ended",
  matchId,
  reason,
});

function send(matchId: string, clientMsgId = "m1") {
  return { v: PROTOCOL_VERSION, type: "chat.send" as const, matchId, clientMsgId, text: "hi" };
}

const relayCtx = { now: NOW, isAvailable: () => true };

describe("chat.leave", () => {
  it("ends both sides in one transition: sender left, partner partner_left", () => {
    const { state, matchId } = matched();
    const result = ok(leave(state, "a", matchId));
    expect(result.send).toEqual([
      { to: "a", event: ended(matchId, "left") },
      { to: "b", event: ended(matchId, "partner_left") },
    ]);
    expect(result.changed).toEqual(["a", "b"]);
    expect(result.state.pairs.size).toBe(0);
    expect(result.state.queue).toEqual([]);
    for (const [key, partner] of [
      ["a", "b"],
      ["b", "a"],
    ] as const) {
      const record = result.state.records.get(key);
      expect(record).toEqual({
        sessionId: sid(key),
        state: "ENDED",
        waitingSince: null,
        queueExpiresAt: null,
        matchId: null,
        partnerSessionId: null,
        lastMatchId: matchId,
        lastPartnerSessionId: sid(partner),
        profile: null,
        locale: null,
        previousPartnerSessionId: null,
      });
      expect(isConsistentRecord(record as never)).toBe(true);
    }
  });

  it("does not change the input state (pure)", () => {
    const { state, matchId } = matched();
    const before = structuredClone([...state.records]);
    leave(state, "a", matchId);
    expect([...state.records]).toEqual(before);
    expect(state.pairs.has(matchId)).toBe(true);
  });

  it("rejects another matchId with stale_match and changes nothing", () => {
    const { state } = matched();
    expect(leave(state, "a", "00000000-0000-4000-8000-999999999999")).toEqual({
      ok: false,
      code: "stale_match",
    });
  });

  it("rejects a leave in IDLE, WAITING, ENDED and for unknown connections with stale_match", () => {
    const { state, matchId } = matched("c", "d");
    const waiting = ok(join(state, "c", context())).state;
    expect(leave(waiting, "c", matchId).ok).toBe(false);
    expect(leave(waiting, "d", matchId).ok).toBe(false);
    expect(leave(waiting, "zzz", matchId).ok).toBe(false);
    const after = ok(leave(waiting, "a", matchId)).state;
    expect(leave(after, "a", matchId)).toEqual({ ok: false, code: "stale_match" });
  });
});

describe("endChat", () => {
  it("is null for a connection that is not MATCHED", () => {
    const state = withConnections("a");
    expect(endChat(state, "a", { self: "left", partner: "partner_left" })).toBeNull();
    expect(endChat(state, "x", { self: "left", partner: "partner_left" })).toBeNull();
  });

  it("supports the block hook for I-21: sender blocked, partner partner_left (indistinguishable)", () => {
    const { state, matchId } = matched();
    const result = endChat(state, "a", { self: "blocked", partner: "partner_left" });
    expect(result?.send).toEqual([
      { to: "a", event: ended(matchId, "blocked") },
      { to: "b", event: ended(matchId, "partner_left") },
    ]);
  });

  it("ends only the caller when the partner is missing from the state", () => {
    const { state, matchId } = matched();
    const records = new Map(state.records);
    records.delete("b");
    const result = endChat({ ...state, records }, "a", { self: "left", partner: "partner_left" });
    expect(result?.send).toEqual([{ to: "a", event: ended(matchId, "left") }]);
    expect(result?.changed).toEqual(["a"]);
    expect(result?.state.pairs.size).toBe(0);
  });
});

describe("disconnects", () => {
  it("tells the partner partner_disconnected and keeps the last match on its side", () => {
    const { state, matchId } = matched();
    const result = removeConnection(state, "a");
    expect(result.send).toEqual([{ to: "b", event: ended(matchId, "partner_disconnected") }]);
    expect(result.changed).toEqual(["b"]);
    expect(result.state.records.has("a")).toBe(false);
    expect(result.state.records.get("b")?.lastMatchId).toBe(matchId);
    expect(result.state.pairs.size).toBe(0);
  });

  it("double close: a second removal of either side sends nothing", () => {
    const { state } = matched();
    const first = removeConnection(state, "a");
    const again = removeConnection(first.state, "a");
    expect(again.send).toEqual([]);
    expect(again.state).toBe(first.state);
    const partner = removeConnection(first.state, "b");
    expect(partner.send).toEqual([]);
    expect(partner.changed).toEqual([]);
    expect(partner.state.records.size).toBe(0);
  });
});

describe("races", () => {
  it("leave vs leave: the second leave (either side) is stale_match; chat.ended once per side", () => {
    const { state, matchId } = matched();
    const first = ok(leave(state, "a", matchId));
    expect(leave(first.state, "b", matchId)).toEqual({ ok: false, code: "stale_match" });
    expect(leave(first.state, "a", matchId)).toEqual({ ok: false, code: "stale_match" });
  });

  it("leave vs message: a chat.send after the leave is stale_match from both sides", () => {
    const { state, matchId } = matched();
    // Before the leave, messages flow.
    expect(relay(state, "b", send(matchId), relayCtx).ok).toBe(true);
    const after = ok(leave(state, "a", matchId)).state;
    expect(relay(after, "b", send(matchId), relayCtx)).toEqual({ ok: false, code: "stale_match" });
    expect(relay(after, "a", send(matchId), relayCtx)).toEqual({ ok: false, code: "stale_match" });
  });

  it("close vs leave: the leave after the partner's close is stale_match", () => {
    const { state, matchId } = matched();
    const closed = removeConnection(state, "a");
    expect(leave(closed.state, "b", matchId)).toEqual({ ok: false, code: "stale_match" });
  });

  it("leave vs close: the leaver's or partner's late close after the leave sends nothing", () => {
    const { state, matchId } = matched();
    const left = ok(leave(state, "a", matchId)).state;
    expect(removeConnection(left, "a").send).toEqual([]);
    expect(removeConnection(left, "b").send).toEqual([]);
    // The other side keeps its ENDED record (and last match) when the leaver disconnects.
    expect(removeConnection(left, "a").state.records.get("b")?.lastMatchId).toBe(matchId);
  });

  it("expiry vs leave: an expired side is removed like a disconnect; the partner's leave is stale", () => {
    // The DO ends an expired connection through the same removal as any other connection loss.
    const { state, matchId } = matched();
    const expired = removeConnection(state, "b");
    expect(expired.send).toEqual([{ to: "a", event: ended(matchId, "partner_disconnected") }]);
    expect(leave(expired.state, "a", matchId).ok).toBe(false);
    // And the reverse order: leave first, then the expiry tells nobody anything.
    const left = ok(leave(state, "a", matchId)).state;
    expect(removeConnection(left, "b").send).toEqual([]);
  });

  it("randomized: chat.ended at most once per side and match, never a chat.message after it", () => {
    for (let seed = 1; seed <= 50; seed++) {
      let x = seed;
      const rand = (n: number) => {
        x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0;
        return x % n;
      };
      // Slots of one session each; a removed connection is replaced by a fresh key of the same
      // session, as the DO does on reconnect (a key is never reused).
      const keys = ["a", "b", "c", "d", "e"];
      const removed = new Set<Key>();
      const ctx = context({ randomIndex: rand });
      let state = withConnections(...keys);
      const endedFor = new Set<string>(); // `${key}|${matchId}`
      const record = (out: readonly Outbound<Key>[]) => {
        for (const { to, event } of out) {
          expect(removed.has(to)).toBe(false);
          if (event.type === "chat.ended") {
            const tag = `${to}|${event.matchId}`;
            expect(endedFor.has(tag)).toBe(false);
            endedFor.add(tag);
          }
          if (event.type === "chat.message") {
            expect(endedFor.has(`${to}|${event.matchId}`)).toBe(false);
          }
        }
      };
      for (let step = 0; step < 200; step++) {
        const slot = rand(keys.length);
        const key = keys[slot] as Key;
        const current = state.records.get(key);
        const matchId = current?.matchId ?? current?.lastMatchId ?? "none";
        switch (rand(4)) {
          case 0: {
            const result = join(state, key, ctx);
            if (result.ok) {
              record(result.send);
              state = result.state;
            }
            break;
          }
          case 1: {
            const result = leave(state, key, matchId);
            if (result.ok) {
              record(result.send);
              state = result.state;
            }
            break;
          }
          case 2: {
            const result = relay(state, key, send(matchId), relayCtx);
            if (result.ok) record(result.send);
            break;
          }
          default: {
            const result = removeConnection(state, key);
            record(result.send);
            state = result.state;
            removed.add(key);
            const fresh = `${key.split("#")[0]}#${step}`;
            keys[slot] = fresh;
            state = addConnection(state, fresh, sid(key.split("#")[0] as Key));
          }
        }
        // Invariants: every record is consistent and pairs hold exactly the MATCHED records.
        let matchedCount = 0;
        for (const r of state.records.values()) {
          expect(isConsistentRecord(r)).toBe(true);
          if (r.state === "MATCHED") matchedCount++;
        }
        expect(state.pairs.size * 2).toBe(matchedCount);
      }
    }
  });
});

describe("after the end", () => {
  it("never starts a new chat on its own: an ENDED side is not a candidate for new joiners", () => {
    const { state, matchId } = matched("c");
    const left = ok(leave(state, "a", matchId)).state;
    const joined = ok(join(left, "c", context()));
    expect(joined.send.map((out) => out.event.type)).toEqual(["queue.waiting"]);
    expect(joined.state.records.get("a")?.state).toBe("ENDED");
    expect(joined.state.records.get("b")?.state).toBe("ENDED");
  });

  it("requeues from ENDED with queue.join and forgets the last match", () => {
    const { state, matchId } = matched("c");
    const ctx = context({ newMatchId: () => "00000000-0000-4000-8000-0000000000ff" });
    let next = ok(leave(state, "a", matchId)).state;
    next = ok(join(next, "c", ctx)).state;
    const rejoin = ok(join(next, "a", ctx));
    expect(rejoin.send.map((out) => out.event.type)).toEqual([
      "queue.waiting",
      "match.found",
      "match.found",
    ]);
    const record = rejoin.state.records.get("a");
    expect(record?.state).toBe("MATCHED");
    expect(record?.lastMatchId).toBeNull();
    expect(record?.matchId).not.toBe(matchId);
    // The old match id is dead for chat events.
    expect(leave(rejoin.state, "a", matchId).ok).toBe(false);
    expect(relay(rejoin.state, "a", send(matchId), relayCtx).ok).toBe(false);
  });

  it("keeps ENDED records across a hibernation restore without new events", () => {
    const { state, matchId } = matched();
    const left = ok(leave(state, "a", matchId)).state;
    const restored = restore(left.records);
    expect(restored.send).toEqual([]);
    expect(restored.invalid).toEqual([]);
    expect(restored.state.records).toEqual(left.records);
    expect(restored.state.pairs.size).toBe(0);
  });
});
