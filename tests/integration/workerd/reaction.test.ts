import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  readAttachment,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { RateLimitConfig } from "../../../src/server/security/rate-limit";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import { REACTIONS } from "../../../src/shared/schemas/common";
import type { ServerEvent } from "../../../src/shared/types";

// POP Reactions (#82) over real sockets, on a fresh Coordinator instance per test: relayed to the current
// partner only, refused outside the current match, limited per session for every kind together (also
// across reconnects and in the attachment that survives hibernation), and never stored beyond their times.

const TEST_SECRET = "integration-test-session-secret-0123456789";

type Stub = DurableObjectStub<MatchingCoordinator>;

class TestClient {
  readonly frames: string[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private waiters: (() => void)[] = [];

  constructor(
    readonly ws: WebSocket,
    readonly session: Session,
  ) {
    this.closed = new Promise((resolve) => {
      ws.addEventListener("close", (event) => {
        resolve({ code: event.code, reason: event.reason });
        this.wake();
      });
    });
    ws.addEventListener("message", (event) => {
      this.frames.push(event.data as string);
      this.wake();
    });
    ws.accept();
  }

  private wake(): void {
    for (const waiter of this.waiters.splice(0)) waiter();
  }

  async next(): Promise<ServerEvent> {
    const deadline = Date.now() + 2_000;
    while (this.frames.length === 0) {
      if (Date.now() > deadline) throw new Error("no frame received");
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
    const decoded = decodeServerEvent(this.frames.shift() as string);
    if (!decoded.ok) throw new Error(`invalid server frame: ${decoded.code}`);
    return decoded.event;
  }

  send(frame: string): void {
    this.ws.send(frame);
  }

  chat(matchId: string, clientMsgId: string, text: string): void {
    this.send(JSON.stringify({ v: 11, type: "chat.send", matchId, clientMsgId, text }));
  }

  async close(): Promise<void> {
    try {
      this.ws.close(CloseCode.normal, "done");
    } catch {
      // already closed
    }
    await this.closed;
  }
}

const clients: TestClient[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  vi.restoreAllMocks();
});

let instances = 0;
function freshCoordinator(): Stub {
  return env.MATCHING_COORDINATOR.getByName(`reaction-test-${Date.now()}-${++instances}`);
}

async function connect(stub: Stub, session?: Session): Promise<TestClient> {
  const s =
    session ?? (await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs)).session;
  const res = await stub.fetch(buildConnectRequest(s));
  expect(res.status).toBe(101);
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  const client = new TestClient(res.webSocket, s);
  clients.push(client);
  expect((await client.next()).type).toBe("session.ready");
  return client;
}

/** Give the DO a moment to deliver anything it might (wrongly) still send. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

const JOIN = '{"v":11,"type":"queue.join"}';

/** Prefix of every test `clientReactionId`: distinctive, so no random id (base64url / UUID) can contain it. */
const REACTION_MARKER = "reaction-marker-";
let reactions = 0;
function react(client: TestClient, matchId: string, reaction = "pop"): string {
  const clientReactionId = `${REACTION_MARKER}${++reactions}`;
  client.send(JSON.stringify({ v: 11, type: "chat.react", matchId, clientReactionId, reaction }));
  return clientReactionId;
}

async function setLimits(stub: Stub, limits: Partial<RateLimitConfig>): Promise<void> {
  await runInDurableObject(stub, (instance: MatchingCoordinator) => {
    instance.rateLimits = { ...instance.rateLimits, ...limits };
  });
}

/** Join `a` then `b` and return the match id both received. */
async function pair(a: TestClient, b: TestClient): Promise<string> {
  a.send(JOIN);
  expect((await a.next()).type).toBe("queue.waiting");
  b.send(JOIN);
  expect((await b.next()).type).toBe("queue.waiting");
  const found = await b.next();
  expect(found.type).toBe("match.found");
  const { matchId } = found as { matchId: string };
  expect(await a.next()).toMatchObject({ type: "match.found", matchId });
  return matchId;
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
      expect(toB).toMatchObject({ v: 11, type: "chat.reaction", matchId, reaction });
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
    await settle();
    expect(c.frames).toEqual([]);
    expect(d.frames).toEqual([]);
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

    a.send(JSON.stringify({ v: 11, type: "chat.leave", matchId: matchAB }));
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
    react(a, matchAB);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    react(b, matchAB);
    expect(await b.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    await settle();
    expect([...c.frames, ...d.frames]).toEqual([]);
  });

  it("delivers nothing after a block, even for the blocked side", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: 11, type: "chat.block", matchId }));
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "blocked" });
    expect(await a.next()).toMatchObject({ type: "chat.blocked" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
    react(b, matchId);
    expect(await b.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    await settle();
    expect(a.frames).toEqual([]);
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
    await settle();
    expect(b.frames).toEqual([]);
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
    await settle();
    expect(b.frames).toEqual([]);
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
    await settle();
    expect(b.frames).toEqual([]);
    // Messages keep their own limit.
    a.send(JSON.stringify({ v: 11, type: "chat.send", matchId, clientMsgId: "m-1", text: "hi" }));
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
    await settle();
    expect(c.frames).toEqual([]);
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
    await settle();
    expect(c.frames).toEqual([]);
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
    const seen: ServerEvent[] = [];
    for (;;) {
      const event = await b.next().catch(() => null);
      if (!event) break;
      seen.push(event);
    }
    expect(seen.map((event) => event.type)).toEqual(["chat.ended"]);
  });

  it("never relays a reaction after chat.ended when it crosses the partner's leave", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    // Sent back to back: whichever is handled first decides; a reaction never follows chat.ended.
    b.send(JSON.stringify({ v: 11, type: "chat.leave", matchId }));
    react(a, matchId, "heart");
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.react" });
    await settle();
    expect(a.frames).toEqual([]);
    expect(b.frames).toEqual([]);

    // The other order: the reaction is relayed first, then the chat ends.
    const [c, d] = [await connect(stub), await connect(stub)];
    const matchId2 = await pair(c, d);
    react(c, matchId2, "pop");
    d.send(JSON.stringify({ v: 11, type: "chat.leave", matchId: matchId2 }));
    expect((await d.next()).type).toBe("chat.reaction");
    expect(await d.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect((await c.next()).type).toBe("chat.reacted");
    expect(await c.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });
  });
});
