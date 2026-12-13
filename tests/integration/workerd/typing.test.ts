import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  readAttachment,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Typing indicator relay (I-11) over real sockets, on a fresh Coordinator instance per test. The pure
// routing and throttle are unit-tested in tests/unit/typing.test.ts; here we check them on the wire.

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":7,"type":"queue.join"}';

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
    this.send(JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId, text }));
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
  return env.MATCHING_COORDINATOR.getByName(`typing-test-${Date.now()}-${++instances}`);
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

/** Join `a` then `b` and return the match id both received. */
async function pair(a: TestClient, b: TestClient): Promise<string> {
  a.send(JOIN);
  expect((await a.next()).type).toBe("queue.waiting");
  b.send(JOIN);
  expect((await b.next()).type).toBe("queue.waiting");
  const found = await b.next();
  expect(found.type).toBe("match.found");
  const { matchId } = found as { matchId: string };
  expect(await a.next()).toEqual({
    v: 7,
    type: "match.found",
    matchId,
    partner: {},
    endsAt: expect.any(Number),
    serverNow: expect.any(Number),
  });
  return matchId;
}

/** Give the DO a moment to deliver anything it might (wrongly) still send. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

function typingFrame(matchId: string, typing = true): string {
  return JSON.stringify({ v: 7, type: "chat.typing", matchId, typing });
}

const STALE_TYPING = {
  v: 7,
  type: "error",
  code: "stale_match",
  fatal: false,
  rejected: "chat.typing",
};

const SERVER_MIN_INTERVAL_MS = LIMITS.typingMinIntervalMs - LIMITS.typingIntervalToleranceMs;

describe("typing relay over real sockets", () => {
  it("delivers typing to the partner only, in both directions, with the sender's value", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const d = await connect(stub);
    const idle = await connect(stub);
    const ab = await pair(a, b);
    const cd = await pair(c, d);

    a.send(typingFrame(ab, true));
    expect(await b.next()).toEqual({ v: 7, type: "chat.typing", matchId: ab, typing: true });
    b.send(typingFrame(ab, false));
    expect(await a.next()).toEqual({ v: 7, type: "chat.typing", matchId: ab, typing: false });
    c.send(typingFrame(cd, true));
    expect(await d.next()).toEqual({ v: 7, type: "chat.typing", matchId: cd, typing: true });

    // Naming another pair's match routes nothing there.
    a.send(typingFrame(cd, true));
    expect(await a.next()).toEqual(STALE_TYPING);

    await settle();
    expect([a.frames, b.frames, c.frames, d.frames, idle.frames]).toEqual([[], [], [], [], []]);
  });

  it("answers stale_match to senders that are not MATCHED (IDLE, WAITING) and delivers nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const idle = await connect(stub);
    const waiting = await connect(stub);
    waiting.send(JOIN);
    expect((await waiting.next()).type).toBe("queue.waiting");

    idle.send(typingFrame(matchId));
    expect(await idle.next()).toEqual(STALE_TYPING);
    waiting.send(typingFrame(matchId));
    expect(await waiting.next()).toEqual(STALE_TYPING);
    a.send(typingFrame("6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69"));
    expect(await a.next()).toEqual(STALE_TYPING);
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  it("rejects malformed typing events (extra destination field, non-boolean) as invalid_event", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: 7, type: "chat.typing", matchId, typing: true, to: "x" }));
    expect(await a.next()).toMatchObject({ code: "invalid_event", rejected: "chat.typing" });
    a.send(JSON.stringify({ v: 7, type: "chat.typing", matchId, typing: "yes" }));
    expect(await a.next()).toMatchObject({ code: "invalid_event", rejected: "chat.typing" });
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("delivers no typing after chat.ended (leave), on either side", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: 7, type: "chat.leave", matchId }));
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });

    a.send(typingFrame(matchId));
    expect(await a.next()).toEqual(STALE_TYPING);
    b.send(typingFrame(matchId));
    expect(await b.next()).toEqual(STALE_TYPING);
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  it("delivers no typing after the partner closed", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await b.close();
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    a.send(typingFrame(matchId));
    expect(await a.next()).toEqual(STALE_TYPING);
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("drops typing silently for a partner whose socket is closing before its close event runs", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      wsB.close(CloseCode.normal, "closing");
      expect(wsB.readyState).not.toBe(WebSocket.OPEN);
      await instance.webSocketMessage(wsA, typingFrame(matchId));
    });
    await b.closed;
    // No answer to the typing event: the next frame is the end of the chat.
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  it("ignores typing from a replaced connection; the partner only sees the chat end", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    const oldA = await runInDurableObject(stub, (_instance, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      return ws;
    });
    const a2 = await connect(stub, a.session);
    expect(await a.next()).toMatchObject({ type: "error", code: "session_replaced" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    // A frame still reaching the old socket is ignored.
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) =>
      instance.webSocketMessage(oldA, typingFrame(matchId)),
    );

    // The new connection starts IDLE: it has no match to type into.
    a2.send(typingFrame(matchId));
    expect(await a2.next()).toEqual(STALE_TYPING);
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("throttles a flood: one typing per interval reaches the partner, excess dropped silently", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    for (let i = 0; i < 30; i++) a.send(typingFrame(matchId, i % 2 === 0));
    // A message right after the flood is still relayed and arrives after the single typing event.
    a.chat(matchId, "after-flood", "hi");
    expect(await b.next()).toEqual({ v: 7, type: "chat.typing", matchId, typing: true });
    expect(await b.next()).toMatchObject({ type: "chat.message", text: "hi" });
    // The sender gets no error for dropped typing, only the ack.
    expect(await a.next()).toMatchObject({ type: "chat.ack", clientMsgId: "after-flood" });

    // The throttle is per connection: the partner's own typing is not affected.
    b.send(typingFrame(matchId, true));
    expect(await a.next()).toEqual({ v: 7, type: "chat.typing", matchId, typing: true });

    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);

    // Once the interval has passed, the next typing goes through again.
    await new Promise((resolve) => setTimeout(resolve, SERVER_MIN_INTERVAL_MS + 100));
    a.send(typingFrame(matchId, false));
    expect(await b.next()).toEqual({ v: 7, type: "chat.typing", matchId, typing: false });
  });

  it("never stores or logs typing state", async () => {
    const stub = freshCoordinator();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => logged.push(...args));
    }
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    // Only the frame counters (I-20 `limits`) may change; nothing about typing is kept.
    const withoutLimits = (ws: WebSocket) => {
      const { limits: _limits, ...rest } = readAttachment(ws) ?? { limits: null };
      return rest;
    };
    const before = await runInDurableObject(stub, (_instance, state) =>
      JSON.stringify(state.getWebSockets().map(withoutLimits)),
    );
    a.send(typingFrame(matchId, true));
    expect((await b.next()).type).toBe("chat.typing");

    const after = await runInDurableObject(stub, async (_instance, state) => ({
      attachments: JSON.stringify(state.getWebSockets().map(withoutLimits)),
      raw: JSON.stringify(state.getWebSockets().map((ws) => ws.deserializeAttachment())),
      stored: [...(await state.storage.list()).keys()],
    }));
    expect(after.attachments).toBe(before);
    expect(after.raw).not.toContain("typing");
    expect(after.stored).toEqual([]);
    expect(JSON.stringify(logged)).not.toContain("typing");
  });
});
