import { runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readAttachment } from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { RateLimitConfig } from "../../../src/server/security/rate-limit";
import { CloseCode, PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { REACTIONS } from "../../../src/shared/schemas/common";
import {
  closeClients,
  connect,
  expectSilent,
  freshCoordinator,
  pair,
  type Stub,
  type TestClient,
} from "./harness";

// POP Reactions (#82) over real sockets, on a fresh Coordinator instance per test: relayed to the current
// partner only, refused outside the current match, limited per session for every kind together (also
// across reconnects and in the attachment that survives hibernation), and never stored beyond their times.

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
});

/** Prefix of every test `clientReactionId`: distinctive, so no random id (base64url / UUID) can contain it. */
const REACTION_MARKER = "reaction-marker-";
let reactions = 0;
function react(client: TestClient, matchId: string, reaction = "pop"): string {
  const clientReactionId = `${REACTION_MARKER}${++reactions}`;
  client.send(
    JSON.stringify({
      v: PROTOCOL_VERSION,
      type: "chat.react",
      matchId,
      clientReactionId,
      reaction,
    }),
  );
  return clientReactionId;
}

async function setLimits(stub: Stub, limits: Partial<RateLimitConfig>): Promise<void> {
  await runInDurableObject(stub, (instance: MatchingCoordinator) => {
    instance.rateLimits = { ...instance.rateLimits, ...limits };
  });
}

describe("POP reactions", () => {
  it("relays each kind to the current partner only, with a server id, and acks the sender", async () => {
    const stub = freshCoordinator();
    const [a, b, c, d] = [
      await connect(stub),
      await connect(stub),
      await connect(stub),
      await connect(stub),
    ];
    const matchId = await pair(a, b);
    await pair(c, d);
    await setLimits(stub, { reactionMinIntervalMs: 0 });

    const seen = new Set<string>();
    for (const reaction of REACTIONS) {
      const clientReactionId = react(a, matchId, reaction);
      const toB = await b.next();
      expect(toB).toMatchObject({ v: PROTOCOL_VERSION, type: "chat.reaction", matchId, reaction });
      const { reactionId } = toB as { reactionId: string };
      expect(seen.has(reactionId)).toBe(false);
      seen.add(reactionId);
      expect(JSON.stringify(toB)).not.toContain(clientReactionId);
      expect(await a.next()).toMatchObject({
        type: "chat.reacted",
        matchId,
        clientReactionId,
        reaction,
      });
    }
    await expectSilent(c, d);
  });

  it("refuses a reaction before a match, for another match and after the chat ended", async () => {
    const stub = freshCoordinator();
    const [a, b, c, d] = [
      await connect(stub),
      await connect(stub),
      await connect(stub),
      await connect(stub),
    ];
    const someMatch = "0b6f1a7e-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
    const early = react(a, someMatch);
    expect(await a.next()).toMatchObject({
      code: "stale_match",
      rejected: "chat.react",
      clientReactionId: early,
    });

    const matchAB = await pair(a, b);
    const matchCD = await pair(c, d);
    react(a, matchCD);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });

    a.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.leave", matchId: matchAB }));
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
    react(a, matchAB);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    react(b, matchAB);
    expect(await b.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    await expectSilent(c, d);
  });

  it("delivers nothing after a block, even for the blocked side", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.block", matchId }));
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "blocked" });
    expect(await a.next()).toMatchObject({ type: "chat.blocked" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
    react(b, matchId);
    expect(await b.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    await expectSilent(a);
  });

  it("refuses an unknown kind, markup or a URL as invalid_event and relays nothing", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    for (const reaction of ["like", "<svg onload=alert(1)>", "https://example.com/x.png", "👍"]) {
      const clientReactionId = react(a, matchId, reaction);
      expect(await a.next()).toMatchObject({
        code: "invalid_event",
        rejected: "chat.react",
        clientReactionId,
      });
    }
    await expectSilent(b);
  });

  it("enforces the minimum interval across kinds and relays nothing over it", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    // A long interval, so the test does not depend on how fast the two frames arrive.
    const interval = 60_000;
    await setLimits(stub, { reactionMinIntervalMs: interval, reactionIntervalToleranceMs: 0 });
    react(a, matchId, "good");
    expect((await b.next()).type).toBe("chat.reaction");
    expect((await a.next()).type).toBe("chat.reacted");
    // Another kind right away: the same limit applies, and the refusal names the refused reaction.
    const clientReactionId = react(a, matchId, "heart");
    const refused = await a.next();
    expect(refused).toMatchObject({
      code: "rate_limited",
      rejected: "chat.react",
      clientReactionId,
    });
    const { retryAfterMs } = refused as { retryAfterMs: number };
    expect(retryAfterMs).toBeGreaterThan(interval - 10_000);
    expect(retryAfterMs).toBeLessThanOrEqual(interval);
    await expectSilent(b);
  });

  it("enforces the per-window count for every kind together", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    await setLimits(stub, {
      reactionMinIntervalMs: 0,
      reactionRate: { count: REACTIONS.length, windowMs: 60_000 },
    });
    for (const reaction of REACTIONS) {
      react(a, matchId, reaction);
      expect((await a.next()).type).toBe("chat.reacted");
      expect((await b.next()).type).toBe("chat.reaction");
    }
    react(a, matchId, "good");
    expect(await a.next()).toMatchObject({ code: "rate_limited", rejected: "chat.react" });
    await expectSilent(b);
    // Messages keep their own limit.
    a.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        type: "chat.send",
        matchId,
        clientMsgId: "m-1",
        text: "hi",
      }),
    );
    expect(await b.next()).toMatchObject({ type: "chat.message", text: "hi" });
    expect(await a.next()).toMatchObject({ type: "chat.ack", clientMsgId: "m-1" });
  });

  it("keeps only the times in the attachment, and the limit survives a reconnect", async () => {
    const stub = freshCoordinator();
    const [a, b, c] = [await connect(stub), await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    await setLimits(stub, {
      requeueCooldownMs: 0,
      reactionMinIntervalMs: 0,
      reactionRate: { count: 1, windowMs: 60_000 },
    });
    const clientReactionId = react(a, matchId, "heart");
    expect((await a.next()).type).toBe("chat.reacted");
    expect((await b.next()).type).toBe("chat.reaction");

    await runInDurableObject(stub, (_instance, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const attachment = readAttachment(ws);
      expect(attachment?.limits.reactions).toHaveLength(1);
      // Quoted kinds and a distinctive id marker: random base64url ids in the attachment cannot match them.
      const serialized = JSON.stringify(attachment);
      expect(serialized).not.toContain(clientReactionId);
      expect(serialized).not.toContain(REACTION_MARKER);
      expect(serialized).not.toMatch(/"heart"|chat\.react/);
    });

    // A new connection of the same session (reload / second tab) starts a new chat with the same count.
    const a2 = await connect(stub, a.session);
    expect(await a.next()).toMatchObject({ code: "session_replaced" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    const matchId2 = await pair(a2, c);
    react(a2, matchId2, "good");
    expect(await a2.next()).toMatchObject({ code: "rate_limited", rejected: "chat.react" });
    await expectSilent(c);
  });

  it("keeps the limit across a hibernation restore and a full disconnect (REACT-04)", async () => {
    const stub = freshCoordinator();
    const [a, b, c] = [await connect(stub), await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    await setLimits(stub, {
      requeueCooldownMs: 0,
      reactionMinIntervalMs: 0,
      reactionRate: { count: 1, windowMs: 60_000 },
    });
    react(a, matchId, "laugh");
    expect((await a.next()).type).toBe("chat.reacted");
    expect((await b.next()).type).toBe("chat.reaction");

    // Hibernation: memory is rebuilt from the attachments; the accepted time comes back with them.
    await runInDurableObject(stub, (instance: MatchingCoordinator) => {
      instance.restoreConnections();
    });
    react(a, matchId, "celebrate");
    expect(await a.next()).toMatchObject({ code: "rate_limited", rejected: "chat.react" });

    // A full disconnect: the limit state waits in DO storage and the next connection picks it up.
    await a.close();
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    const a2 = await connect(stub, a.session);
    const matchId2 = await pair(a2, c);
    react(a2, matchId2, "pop");
    expect(await a2.next()).toMatchObject({ code: "rate_limited", rejected: "chat.react" });
    await expectSilent(c);
  });

  it("closes a client that keeps sending refused reactions with policy_violation / 4008", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    await setLimits(stub, {
      reactionMinIntervalMs: 60_000,
      reactionIntervalToleranceMs: 0,
      violationRate: { count: 3, windowMs: 60_000 },
    });
    react(a, matchId, "good");
    expect((await a.next()).type).toBe("chat.reacted");
    expect((await b.next()).type).toBe("chat.reaction");
    // A modified client ignoring the limit: every refusal counts as a violation.
    for (let i = 0; i < 10; i++) react(a, matchId, REACTIONS[i % REACTIONS.length]);
    expect((await a.closed).code).toBe(CloseCode.policyViolation);
    // The partner only learns that the chat ended; none of the refused reactions reached it.
    const seen = await b.untilPong();
    expect(seen.map((event) => event.type)).toEqual(["chat.ended"]);
  });

  it("never relays a reaction after chat.ended when it crosses the partner's leave", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    // Sent back to back: whichever is handled first decides; a reaction never follows chat.ended.
    b.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.leave", matchId }));
    react(a, matchId, "heart");
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    await expectSilent(a, b);

    // The other order: the reaction is relayed first, then the chat ends.
    const [c, d] = [await connect(stub), await connect(stub)];
    const matchId2 = await pair(c, d);
    react(c, matchId2, "pop");
    d.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.leave", matchId: matchId2 }));
    expect((await d.next()).type).toBe("chat.reaction");
    expect(await d.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect((await c.next()).type).toBe("chat.reacted");
    expect(await c.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
  });
});
