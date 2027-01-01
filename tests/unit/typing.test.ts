import { describe, expect, it } from "vitest";
import { LIMITS } from "../../src/config/limits";
import {
  addConnection,
  type ChatTypingEvent,
  emptyMatchingState,
  isTypingThrottled,
  type JoinContext,
  join,
  leave,
  type MatchingState,
  type MatchRecord,
  noCooldown,
  noExclusion,
  relayTyping,
  removeConnection,
  resolvePartner,
  type Transition,
  type TypingContext,
} from "../../src/server/matching";
import { PROTOCOL_VERSION } from "../../src/shared/protocol";
import { ServerEventSchema } from "../../src/shared/schemas";

type Key = string;

const NOW = 1_000_000;
const MIN = LIMITS.typingMinIntervalMs - LIMITS.typingIntervalToleranceMs;
const MATCH_1 = "00000000-0000-4000-8000-000000000001";
const MATCH_2 = "00000000-0000-4000-8000-000000000002";
const OTHER_MATCH = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";

function joinContext(): JoinContext<Key> {
  let n = 0;
  return {
    now: NOW,
    queueTimeoutMs: 300_000,
    queueMaxLength: 100,
    queueFullRetryAfterMs: 10_000,
    opensInMs: 0,
    localePreferenceMs: 10_000,
    randomIndex: () => 0,
    newMatchId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    isExcluded: noExclusion,
    requeueCooldownMs: noCooldown,
    isAvailable: () => true,
  };
}

function ok(transition: Transition<Key>): MatchingState<Key> {
  if (!transition.ok) throw new Error(`rejected: ${transition.code}`);
  return transition.state;
}

/** a+b paired in MATCH_1, c+d paired in MATCH_2, e IDLE. */
function twoPairs(): MatchingState<Key> {
  let state = ["a", "b", "c", "d", "e"].reduce(
    (s, key) => addConnection(s, key, `session-${key}`),
    emptyMatchingState<Key>(),
  );
  const ctx = joinContext();
  for (const key of ["a", "b", "c", "d"]) state = ok(join(state, key, ctx));
  return state;
}

function typing(matchId: string, value = true): ChatTypingEvent {
  return { v: PROTOCOL_VERSION, type: "chat.typing", matchId, typing: value };
}

function ctx(overrides: Partial<TypingContext<Key>> = {}): TypingContext<Key> {
  return { now: NOW, isAvailable: () => true, minIntervalMs: MIN, last: undefined, ...overrides };
}

describe("isTypingThrottled", () => {
  it("lets the first event of a connection through", () => {
    expect(isTypingThrottled(undefined, MATCH_1, NOW, MIN)).toBe(false);
  });

  it("drops events within the interval and lets the next one through at its end", () => {
    const last = { matchId: MATCH_1, at: NOW };
    expect(isTypingThrottled(last, MATCH_1, NOW, MIN)).toBe(true);
    expect(isTypingThrottled(last, MATCH_1, NOW + MIN - 1, MIN)).toBe(true);
    expect(isTypingThrottled(last, MATCH_1, NOW + MIN, MIN)).toBe(false);
  });

  it("never lets a previous match throttle a new one", () => {
    expect(isTypingThrottled({ matchId: MATCH_1, at: NOW }, MATCH_2, NOW, MIN)).toBe(false);
  });

  it("fails closed when the clock goes backwards", () => {
    expect(isTypingThrottled({ matchId: MATCH_1, at: NOW }, MATCH_1, NOW - 10_000, MIN)).toBe(true);
  });

  it("accepts a well-behaved client's interval with network jitter", () => {
    // Client sends exactly every typingMinIntervalMs; the second frame arrives early by the tolerance.
    const last = { matchId: MATCH_1, at: NOW };
    const early = NOW + LIMITS.typingMinIntervalMs - LIMITS.typingIntervalToleranceMs;
    expect(isTypingThrottled(last, MATCH_1, early, MIN)).toBe(false);
  });
});

describe("resolvePartner", () => {
  it("resolves the partner from the pair index in both directions", () => {
    const state = twoPairs();
    const available = () => true;
    expect(resolvePartner(state, "a", MATCH_1, available)).toEqual({ ok: true, to: "b" });
    expect(resolvePartner(state, "d", MATCH_2, available)).toEqual({ ok: true, to: "c" });
  });

  it("tells an unavailable partner apart from a stale match", () => {
    const state = twoPairs();
    expect(resolvePartner(state, "a", MATCH_1, (k) => k !== "b")).toEqual({
      ok: false,
      code: "partner_unavailable",
    });
    expect(resolvePartner(state, "a", MATCH_2, () => false)).toEqual({
      ok: false,
      code: "stale_match",
    });
  });
});

describe("relayTyping", () => {
  it("forwards chat.typing to the partner only, with the sender's value", () => {
    const state = twoPairs();
    for (const value of [true, false]) {
      const result = relayTyping(state, "a", typing(MATCH_1, value), ctx());
      expect(result).toEqual({
        kind: "forward",
        to: "b",
        event: { v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH_1, typing: value },
        forwarded: { matchId: MATCH_1, at: NOW },
      });
      if (result.kind !== "forward") throw new Error("not forwarded");
      expect(ServerEventSchema.parse(result.event)).toEqual(result.event);
    }
  });

  it("keeps pairs isolated", () => {
    const state = twoPairs();
    const fromB = relayTyping(state, "b", typing(MATCH_1), ctx());
    expect(fromB.kind === "forward" && fromB.to).toBe("a");
    const fromC = relayTyping(state, "c", typing(MATCH_2), ctx());
    expect(fromC.kind === "forward" && fromC.to).toBe("d");
    // Naming another pair's match routes nothing there.
    expect(relayTyping(state, "a", typing(MATCH_2), ctx())).toEqual({ kind: "stale_match" });
  });

  it("never changes the matching state", () => {
    const state = twoPairs();
    const before = JSON.stringify([...state.records]);
    relayTyping(state, "a", typing(MATCH_1), ctx());
    expect(JSON.stringify([...state.records])).toBe(before);
  });

  it.each([
    ["another pair's matchId", "a", MATCH_2],
    ["an unknown matchId", "a", OTHER_MATCH],
    ["an IDLE sender", "e", MATCH_1],
    ["an unknown sender", "z", MATCH_1],
  ])("answers stale_match for %s", (_name, from, matchId) => {
    expect(relayTyping(twoPairs(), from, typing(matchId), ctx())).toEqual({ kind: "stale_match" });
  });

  it("answers stale_match for a WAITING sender", () => {
    const state = ok(join(twoPairs(), "e", joinContext()));
    expect(relayTyping(state, "e", typing(MATCH_1), ctx())).toEqual({ kind: "stale_match" });
  });

  it("answers stale_match after the chat ended (leave or lost partner), so nothing follows chat.ended", () => {
    const left = leave(twoPairs(), "a", MATCH_1);
    if (!left.ok) throw new Error("leave rejected");
    expect(relayTyping(left.state, "a", typing(MATCH_1), ctx())).toEqual({ kind: "stale_match" });
    expect(relayTyping(left.state, "b", typing(MATCH_1), ctx())).toEqual({ kind: "stale_match" });

    const removed = removeConnection(twoPairs(), "b");
    expect(relayTyping(removed.state, "a", typing(MATCH_1), ctx())).toEqual({
      kind: "stale_match",
    });
  });

  it("answers stale_match when the pair is inconsistent", () => {
    const state = twoPairs();
    const records = new Map(state.records);
    const b = records.get("b") as MatchRecord;
    records.set("b", { ...b, partnerSessionId: "session-x" });
    expect(relayTyping({ ...state, records }, "a", typing(MATCH_1), ctx())).toEqual({
      kind: "stale_match",
    });
  });

  it("drops silently when the partner's connection is going away", () => {
    expect(
      relayTyping(twoPairs(), "a", typing(MATCH_1), ctx({ isAvailable: (k) => k !== "b" })),
    ).toEqual({ kind: "drop", reason: "partner_unavailable" });
  });

  it("throttles a burst: one forward per interval, excess dropped", () => {
    const state = twoPairs();
    let last: TypingContext<Key>["last"];
    let forwarded = 0;
    // 50 events, 100 ms apart: 5 s of flooding.
    for (let i = 0; i < 50; i++) {
      const result = relayTyping(
        state,
        "a",
        typing(MATCH_1, i % 2 === 0),
        ctx({ now: NOW + i * 100, last }),
      );
      if (result.kind === "forward") {
        forwarded++;
        last = result.forwarded;
      } else {
        expect(result).toEqual({ kind: "drop", reason: "throttled" });
      }
    }
    expect(forwarded).toBe(Math.ceil(5_000 / MIN));
  });

  it("checks the match before the throttle: a throttled sender still gets stale_match for another match", () => {
    const last = { matchId: MATCH_1, at: NOW };
    expect(relayTyping(twoPairs(), "a", typing(OTHER_MATCH), ctx({ last }))).toEqual({
      kind: "stale_match",
    });
  });
});
