import { describe, expect, it } from "vitest";
import {
  addConnection,
  type ChatReactEvent,
  type ChatSendEvent,
  emptyMatchingState,
  type JoinContext,
  join,
  type MatchingState,
  type MatchRecord,
  noCooldown,
  noExclusion,
  partnerOf,
  type RelayContext,
  relay,
  relayReaction,
  removeConnection,
  type Transition,
} from "../../src/server/matching";
import { PROTOCOL_VERSION } from "../../src/shared/protocol";
import { ServerEventSchema } from "../../src/shared/schemas";

type Key = string;

const NOW = 1_000_000;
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

function send(matchId: string, text = "hello", clientMsgId = "m-1"): ChatSendEvent {
  return { v: PROTOCOL_VERSION, type: "chat.send", matchId, clientMsgId, text };
}

const ctx: RelayContext<Key> = { now: NOW + 5, isAvailable: () => true };

describe("relay", () => {
  it("delivers chat.message to the partner and chat.ack to the sender with one sentAt", () => {
    const state = twoPairs();
    const result = relay(state, "a", send(MATCH_1, "hi 👋", "c-9"), ctx);
    expect(result).toEqual({
      ok: true,
      send: [
        {
          to: "b",
          event: {
            v: PROTOCOL_VERSION,
            type: "chat.message",
            matchId: MATCH_1,
            text: "hi 👋",
            sentAt: NOW + 5,
          },
        },
        {
          to: "a",
          event: {
            v: PROTOCOL_VERSION,
            type: "chat.ack",
            matchId: MATCH_1,
            clientMsgId: "c-9",
            sentAt: NOW + 5,
          },
        },
      ],
    });
    // Both events satisfy the shared server schema; clientMsgId never reaches the partner.
    if (!result.ok) throw new Error("rejected");
    for (const { event } of result.send) expect(ServerEventSchema.parse(event)).toEqual(event);
    expect(JSON.stringify(result.send[0])).not.toContain("c-9");
  });

  it("works in both directions and keeps pairs isolated", () => {
    const state = twoPairs();
    const fromB = relay(state, "b", send(MATCH_1), ctx);
    expect(fromB.ok && fromB.send.map((o) => o.to)).toEqual(["a", "b"]);
    const fromD = relay(state, "d", send(MATCH_2), ctx);
    expect(fromD.ok && fromD.send.map((o) => o.to)).toEqual(["c", "d"]);
  });

  it("never changes the matching state", () => {
    const state = twoPairs();
    const before = JSON.stringify([...state.records]);
    relay(state, "a", send(MATCH_1), ctx);
    expect(JSON.stringify([...state.records])).toBe(before);
  });

  it.each([
    ["another pair's matchId", "a", MATCH_2],
    ["an unknown matchId", "a", OTHER_MATCH],
    ["an IDLE sender", "e", MATCH_1],
    ["an unknown sender", "z", MATCH_1],
  ])("answers stale_match for %s", (_name, from, matchId) => {
    expect(relay(twoPairs(), from, send(matchId), ctx)).toEqual({ ok: false, code: "stale_match" });
  });

  it("answers stale_match for a WAITING sender", () => {
    const state = ok(join(twoPairs(), "e", joinContext()));
    expect(relay(state, "e", send(MATCH_1), ctx)).toEqual({ ok: false, code: "stale_match" });
  });

  it("answers stale_match after the partner's connection ended (ENDED sender)", () => {
    const removed = removeConnection(twoPairs(), "b");
    expect(relay(removed.state, "a", send(MATCH_1), ctx)).toEqual({
      ok: false,
      code: "stale_match",
    });
  });

  it("refuses inside relay itself when the partner's record is gone but the sender is still MATCHED", () => {
    // Rule 1 passes (the sender is MATCHED on MATCH_1); relay must still find no partner to deliver to.
    const state = twoPairs();
    const records = new Map(state.records);
    records.delete("b");
    expect(relay({ ...state, records }, "a", send(MATCH_1), ctx)).toEqual({
      ok: false,
      code: "stale_match",
    });
  });

  it("refuses inside relay itself when the partner already left the match (ENDED)", () => {
    const state = twoPairs();
    const records = new Map(state.records);
    const b = records.get("b") as MatchRecord;
    records.set("b", {
      ...b,
      state: "ENDED",
      matchId: null,
      partnerSessionId: null,
      lastMatchId: MATCH_1,
      lastPartnerSessionId: "session-a",
    });
    expect(relay({ ...state, records }, "a", send(MATCH_1), ctx)).toEqual({
      ok: false,
      code: "stale_match",
    });
  });

  it("delivers nothing to a partner that is no longer available", () => {
    const state = twoPairs();
    const result = relay(state, "a", send(MATCH_1), { ...ctx, isAvailable: (k) => k !== "b" });
    expect(result).toEqual({ ok: false, code: "stale_match" });
  });

  it("refuses to route through an inconsistent pair index", () => {
    const state = twoPairs();
    // The pair index names a connection of another pair: the records do not agree, nothing is sent.
    const pairs = new Map(state.pairs);
    pairs.set(MATCH_1, ["a", "c"]);
    expect(relay({ ...state, pairs }, "a", send(MATCH_1), ctx)).toEqual({
      ok: false,
      code: "stale_match",
    });
    // A pair entry that does not contain the sender cannot be used by it.
    pairs.set(MATCH_1, ["b", "c"]);
    expect(relay({ ...state, pairs }, "a", send(MATCH_1), ctx)).toEqual({
      ok: false,
      code: "stale_match",
    });
  });
});

describe("partnerOf", () => {
  it("resolves the other side of the current pair only", () => {
    const state = twoPairs();
    expect(partnerOf(state, "a")).toBe("b");
    expect(partnerOf(state, "d")).toBe("c");
    expect(partnerOf(state, "e")).toBeUndefined();
    expect(partnerOf(state, "zzz")).toBeUndefined();
    expect(partnerOf(removeConnection(state, "b").state, "a")).toBeUndefined();
    const pairs = new Map(state.pairs);
    pairs.set(MATCH_1, ["c", "d"]);
    expect(partnerOf({ ...state, pairs }, "a")).toBeUndefined();
  });
});

describe("relayReaction (POP Reactions)", () => {
  const REACTION_ID = "0b6f1a7e-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
  const reactCtx = { ...ctx, newReactionId: () => REACTION_ID };
  const react = (
    matchId: string,
    reaction: ChatReactEvent["reaction"] = "pop",
  ): ChatReactEvent => ({
    v: PROTOCOL_VERSION,
    type: "chat.react",
    matchId,
    clientReactionId: "r-1",
    reaction,
  });

  it("sends chat.reaction to the partner and chat.reacted to the sender, never the client id", () => {
    const result = relayReaction(twoPairs(), "a", react(MATCH_1, "heart"), reactCtx);
    expect(result).toEqual({
      ok: true,
      send: [
        {
          to: "b",
          event: {
            v: PROTOCOL_VERSION,
            type: "chat.reaction",
            matchId: MATCH_1,
            reactionId: REACTION_ID,
            reaction: "heart",
            sentAt: NOW + 5,
          },
        },
        {
          to: "a",
          event: {
            v: PROTOCOL_VERSION,
            type: "chat.reacted",
            matchId: MATCH_1,
            clientReactionId: "r-1",
            reaction: "heart",
            sentAt: NOW + 5,
          },
        },
      ],
    });
    if (!result.ok) throw new Error("rejected");
    for (const { event } of result.send) expect(ServerEventSchema.parse(event)).toEqual(event);
    expect(JSON.stringify(result.send[0])).not.toContain("r-1");
  });

  it("keeps pairs isolated and never changes the matching state", () => {
    const state = twoPairs();
    const before = JSON.stringify([...state.records]);
    const fromD = relayReaction(state, "d", react(MATCH_2), reactCtx);
    expect(fromD.ok && fromD.send.map((o) => o.to)).toEqual(["c", "d"]);
    expect(JSON.stringify([...state.records])).toBe(before);
  });

  it.each([
    ["another pair's matchId", "a", MATCH_2],
    ["an unknown matchId", "a", OTHER_MATCH],
    ["an IDLE sender", "e", MATCH_1],
  ])("answers stale_match for %s", (_name, from, matchId) => {
    expect(relayReaction(twoPairs(), from, react(matchId), reactCtx)).toEqual({
      ok: false,
      code: "stale_match",
    });
  });

  it("delivers nothing to a partner that is no longer available", () => {
    const result = relayReaction(twoPairs(), "a", react(MATCH_1), {
      ...reactCtx,
      isAvailable: (k) => k !== "b",
    });
    expect(result).toEqual({ ok: false, code: "stale_match" });
  });

  it("answers stale_match once the partner has left the match", () => {
    const state = removeConnection(twoPairs(), "b").state;
    expect(relayReaction(state, "a", react(MATCH_1), reactCtx)).toEqual({
      ok: false,
      code: "stale_match",
    });
  });
});
