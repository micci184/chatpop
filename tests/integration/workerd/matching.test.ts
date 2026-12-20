import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  ATTACHMENT_VERSION,
  buildConnectRequest,
  type ConnectionAttachment,
  ConnectionAttachmentSchema,
  readAttachment,
} from "../../../src/server/durable-objects/connection";
import { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Matching runs against real sockets on a fresh Coordinator instance per test, so no queue entry can
// leak from one test into another. The Worker route in front of it is covered by websocket.test.ts.

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":12,"type":"queue.join"}';
const CANCEL = '{"v":12,"type":"queue.cancel"}';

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

  /** Close from the client side and wait until the server has completed the handshake. */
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
  return env.MATCHING_COORDINATOR.getByName(`matching-test-${Date.now()}-${++instances}`);
}

/** Turn off the requeue cooldown (I-20) on this instance, for tests about something else. */
function disableCooldown(stub: Stub): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.rateLimits = { ...instance.rateLimits, requeueCooldownMs: 0 };
  });
}

async function newSession(): Promise<Session> {
  return (await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs)).session;
}

/** Connect `session` (a new one by default) straight to the DO and consume `session.ready`. */
async function connect(stub: Stub, session?: Session): Promise<TestClient> {
  const s = session ?? (await newSession());
  const res = await stub.fetch(buildConnectRequest(s));
  expect(res.status).toBe(101);
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  const client = new TestClient(res.webSocket, s);
  clients.push(client);
  expect((await client.next()).type).toBe("session.ready");
  return client;
}

async function expectWaiting(client: TestClient): Promise<void> {
  const before = Date.now();
  const event = await client.next();
  expect(event.type).toBe("queue.waiting");
  const { expiresAt } = event as { expiresAt: number };
  expect(expiresAt).toBeGreaterThanOrEqual(before + LIMITS.queueTimeoutMs - 1_000);
  expect(expiresAt).toBeLessThanOrEqual(Date.now() + LIMITS.queueTimeoutMs + 1_000);
}

async function expectMatch(client: TestClient): Promise<string> {
  const event = await client.next();
  expect(event.type).toBe("match.found");
  return (event as { matchId: string }).matchId;
}

/** Join `a` then `b` and return the match id both received. */
async function pair(a: TestClient, b: TestClient): Promise<string> {
  a.send(JOIN);
  await expectWaiting(a);
  b.send(JOIN);
  await expectWaiting(b);
  const matchId = await expectMatch(b);
  expect(await expectMatch(a)).toBe(matchId);
  return matchId;
}

/** The attachment of the session's live socket, or null if it has none. */
function attachment(stub: Stub, client: TestClient): Promise<ConnectionAttachment | null> {
  return runInDurableObject(stub, (_instance, state) => {
    const live = state
      .getWebSockets(client.session.sessionId)
      .map((ws) => readAttachment(ws))
      .filter((a) => a !== null);
    return live[0] ?? null;
  });
}

/** Give the DO a moment to deliver anything it might (wrongly) still send. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

describe("matchmaking over real sockets", () => {
  it("pairs two clients: both get match.found with the same matchId", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    expect(await attachment(stub, a)).toMatchObject({
      state: "MATCHED",
      matchId,
      partnerSessionId: b.session.sessionId,
      waitingSince: null,
      queueExpiresAt: null,
    });
    expect(await attachment(stub, b)).toMatchObject({
      state: "MATCHED",
      matchId,
      partnerSessionId: a.session.sessionId,
    });
    // The partner's identity never reaches a client.
    expect(JSON.stringify([a.frames, b.frames])).not.toContain(a.session.sessionId);
  });

  it("leaves the third of three clients waiting", async () => {
    const stub = freshCoordinator();
    const [a, b, c] = [await connect(stub), await connect(stub), await connect(stub)];
    await pair(a, b);
    c.send(JOIN);
    await expectWaiting(c);
    await settle();
    expect(c.frames).toEqual([]);
    expect(await attachment(stub, c)).toMatchObject({ state: "WAITING", matchId: null });
    expect((await attachment(stub, c))?.waitingSince).toEqual(expect.any(Number));
  });

  it("rejects a second queue.join with invalid_state", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(JOIN);
    await expectWaiting(a);
    a.send(JOIN);
    expect(await a.next()).toEqual({
      v: 12,
      type: "error",
      code: "invalid_state",
      fatal: false,
      rejected: "queue.join",
    });
    expect((await attachment(stub, a))?.state).toBe("WAITING");
  });

  it("cancels a queue entry: queue.left{cancelled}, IDLE, and no longer a candidate", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    a.send(JOIN);
    await expectWaiting(a);
    a.send(CANCEL);
    expect(await a.next()).toEqual({ v: 12, type: "queue.left", reason: "cancelled" });
    expect(await attachment(stub, a)).toMatchObject({
      state: "IDLE",
      waitingSince: null,
      queueExpiresAt: null,
    });

    b.send(JOIN);
    await expectWaiting(b);
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  it("rejects a cancel after the match with invalid_state", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    await pair(a, b);
    a.send(CANCEL);
    expect(await a.next()).toEqual({
      v: 12,
      type: "error",
      code: "invalid_state",
      fatal: false,
      rejected: "queue.cancel",
    });
    expect((await attachment(stub, a))?.state).toBe("MATCHED");
  });

  it("removes a waiting client from the queue when it closes", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    a.send(JOIN);
    await expectWaiting(a);
    await a.close();

    b.send(JOIN);
    await expectWaiting(b);
    await settle();
    expect(b.frames).toEqual([]);
    // The queue holds b only: c is paired with b.
    c.send(JOIN);
    await expectWaiting(c);
    const matchId = await expectMatch(c);
    expect(await expectMatch(b)).toBe(matchId);
  });

  it("ends the chat when a matched client closes: the partner gets partner_disconnected", async () => {
    const stub = freshCoordinator();
    await disableCooldown(stub);
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await a.close();

    expect(await b.next()).toEqual({
      v: 12,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });
    // The last partner stays server-side for block / report while ENDED.
    expect(await attachment(stub, b)).toMatchObject({
      state: "ENDED",
      matchId: null,
      partnerSessionId: null,
      lastMatchId: matchId,
      lastPartnerSessionId: a.session.sessionId,
    });

    // The dead match id is stale for chat events; the partner may search again.
    b.send(JSON.stringify({ v: 12, type: "chat.send", matchId, clientMsgId: "m1", text: "hi" }));
    expect(await b.next()).toEqual({
      v: 12,
      type: "error",
      code: "stale_match",
      fatal: false,
      rejected: "chat.send",
      clientMsgId: "m1",
    });
    b.send(JOIN);
    await expectWaiting(b);
    expect(await attachment(stub, b)).toMatchObject({
      state: "WAITING",
      lastMatchId: null,
      lastPartnerSessionId: null,
    });
  });

  it("rejects chat events for another match with stale_match", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    await pair(a, b);
    const other = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";
    a.send(JSON.stringify({ v: 12, type: "chat.leave", matchId: other }));
    expect(await a.next()).toEqual({
      v: 12,
      type: "error",
      code: "stale_match",
      fatal: false,
      rejected: "chat.leave",
    });
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("ends the chat of a replaced connection and does not resurrect the pair", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    const a2 = await connect(stub, a.session);
    expect(await a.next()).toMatchObject({ type: "error", code: "session_replaced" });
    expect(await b.next()).toEqual({
      v: 12,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });
    expect(await attachment(stub, a2)).toMatchObject({ state: "IDLE", matchId: null });

    // A wake-up after hibernation restores nothing of the old pair.
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) => {
      instance.restoreConnections();
    });
    await settle();
    expect([a2.frames, b.frames]).toEqual([[], []]);
    expect((await attachment(stub, a2))?.state).toBe("IDLE");
    expect((await attachment(stub, b))?.state).toBe("ENDED");
  });

  // Current behaviour, on purpose: avoiding the immediate previous partner (plan F-07 "new partner") is
  // deferred to a later issue (I-21 or I-16). Change this test when that lands.
  it("re-matches the same two sessions at once if both search again (previous-partner avoidance deferred)", async () => {
    const stub = freshCoordinator();
    await disableCooldown(stub);
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await a.close();
    expect((await b.next()).type).toBe("chat.ended");

    const a2 = await connect(stub, a.session);
    const again = await pair(a2, b);
    expect(again).not.toBe(matchId);
  });

  it("never matches a waiter whose socket is closing (its close event not yet processed)", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    a.send(JOIN);
    await expectWaiting(a);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      // The server starts closing a; its webSocketClose has not run, so a is still queued in memory.
      wsA.close(CloseCode.normal, "closing");
      expect(wsA.readyState).not.toBe(WebSocket.OPEN);
      await instance.webSocketMessage(wsB, JOIN);
    });
    await expectWaiting(b);
    await a.closed;
    await settle();
    expect(b.frames).toEqual([]);
    expect(a.frames).toEqual([]);

    // b kept its place: the next joiner is paired with b.
    c.send(JOIN);
    await expectWaiting(c);
    const matchId = await expectMatch(c);
    expect(await expectMatch(b)).toBe(matchId);
  });

  it("ends a socket whose attachment became unreadable when a transition changes it", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (_instance, state) => {
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      wsB.serializeAttachment({ broken: true });
    });
    await a.close();

    // A socket that cannot carry the new state gets none of its events, only the 4500 close
    // (which the client treats as a lost connection, protocol §6).
    expect(await b.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(b.frames).toEqual([]);
    expect(matchId).toBeTruthy();
    expect(errors).toHaveBeenCalledWith(
      JSON.stringify({ event: "matching_invariant_violated", category: "attachment_unreadable" }),
    );
    expect(JSON.stringify(errors.mock.calls)).not.toContain(b.session.sessionId);
  });
});

// Hibernation is emulated by `restoreConnections()`, which discards the in-memory queue and pair index
// and rebuilds them from the attachments, exactly as the constructor does after a real wake-up.
describe("hibernation restore", () => {
  it("rebuilds the queue and pairs from attachments without telling the clients", async () => {
    const stub = freshCoordinator();
    const [a, b, c, d] = [
      await connect(stub),
      await connect(stub),
      await connect(stub),
      await connect(stub),
    ];
    const matchId = await pair(a, b);
    c.send(JOIN);
    await expectWaiting(c);

    const restored = await runInDurableObject<MatchingCoordinator, ConnectionAttachment[]>(
      stub,
      (instance) => instance.restoreConnections(),
    );
    expect(restored).toHaveLength(4);
    for (const attachment of restored) {
      expect(ConnectionAttachmentSchema.safeParse(attachment).success).toBe(true);
    }
    await settle();
    expect([a.frames, b.frames, c.frames]).toEqual([[], [], []]);

    // The restored queue: d is paired with c.
    d.send(JOIN);
    await expectWaiting(d);
    const second = await expectMatch(d);
    expect(await expectMatch(c)).toBe(second);
    expect(second).not.toBe(matchId);

    // The restored pair: closing a still ends b's chat.
    await a.close();
    expect(await b.next()).toEqual({
      v: 12,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });
  });

  it("ends a pair whose other side is missing: the remaining side gets partner_disconnected", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance, state) => {
      // a's connection is gone without a close event reaching the object (e.g. lost while evicted).
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      ws.serializeAttachment({ av: ATTACHMENT_VERSION, ended: true });
      instance.restoreConnections();
    });

    expect(await b.next()).toEqual({
      v: 12,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });
    expect(await attachment(stub, b)).toMatchObject({
      state: "ENDED",
      lastMatchId: matchId,
      lastPartnerSessionId: a.session.sessionId,
    });
  });

  it("ends both sides of a pair whose attachments do not name each other", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const current = readAttachment(ws) as ConnectionAttachment;
      ws.serializeAttachment({ ...current, partnerSessionId: "B".repeat(43) });
      instance.restoreConnections();
    });

    for (const client of [a, b]) {
      expect(await client.next()).toEqual({
        v: 12,
        type: "chat.ended",
        matchId,
        reason: "partner_disconnected",
      });
      expect((await attachment(stub, client))?.state).toBe("ENDED");
    }
  });

  it("ends a pair whose other side is CLOSING at restore; its late close sends nothing more", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      // a is closing but not yet marked ended: restore skips it as a non-OPEN socket.
      wsA.close(CloseCode.normal, "closing");
      instance.restoreConnections();
    });
    expect(await b.next()).toEqual({
      v: 12,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });

    // The late webSocketClose of a finds nothing left to end.
    await a.closed;
    await settle();
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  // vitest-pool-workers cannot evict a live instance, so a real wake-up is approximated by running the
  // constructor over the same sockets. The runtime still routes events to the original instance.
  it("restores through the real constructor, which sends chat.ended for a broken pair", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (_instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      wsA.serializeAttachment({ av: ATTACHMENT_VERSION, ended: true });
      new MatchingCoordinator(state, env);
    });
    expect(await b.next()).toEqual({
      v: 12,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  it("closes a socket whose matching fields are inconsistent with 4500", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(JOIN);
    await expectWaiting(a);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const current = readAttachment(ws) as ConnectionAttachment;
      ws.serializeAttachment({ ...current, waitingSince: null });
      instance.restoreConnections();
    });
    expect(await a.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });

    // It is gone from the queue: the next joiner waits.
    const b = await connect(stub);
    b.send(JOIN);
    await expectWaiting(b);
    await settle();
    expect(b.frames).toEqual([]);
  });
});
