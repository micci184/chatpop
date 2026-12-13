import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  markEnded,
  readAttachment,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Message relay (I-09) over real sockets, on a fresh Coordinator instance per test. Text validation
// itself is unit-tested in tests/unit/protocol.test.ts; here we check it is enforced on the wire.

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
  return env.MATCHING_COORDINATOR.getByName(`relay-test-${Date.now()}-${++instances}`);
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

function staleMatch(clientMsgId: string) {
  return {
    v: 7,
    type: "error",
    code: "stale_match",
    fatal: false,
    rejected: "chat.send",
    clientMsgId,
  };
}

async function expectRelayed(
  from: TestClient,
  to: TestClient,
  matchId: string,
  clientMsgId: string,
  text: string,
): Promise<void> {
  const message = await to.next();
  expect(message).toMatchObject({ v: 7, type: "chat.message", matchId, text });
  const ack = await from.next();
  expect(ack).toMatchObject({ v: 7, type: "chat.ack", matchId, clientMsgId });
  expect((ack as { sentAt: number }).sentAt).toBe((message as { sentAt: number }).sentAt);
}

describe("message relay over real sockets", () => {
  it("relays messages in both directions, in order, with chat.ack to the sender", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    const texts = [
      "hello",
      "こんにちは 👋",
      "line one\nline two",
      "مرحبا\u200f",
      "👨\u200d👩\u200d👧",
    ];
    for (const [i, text] of texts.entries()) a.chat(matchId, `a-${i}`, text);
    for (const [i, text] of texts.entries()) {
      const message = await b.next();
      expect(message).toEqual({
        v: 7,
        type: "chat.message",
        matchId,
        text,
        sentAt: expect.any(Number),
      });
      expect(await a.next()).toEqual({
        v: 7,
        type: "chat.ack",
        matchId,
        clientMsgId: `a-${i}`,
        sentAt: (message as { sentAt: number }).sentAt,
      });
    }

    b.chat(matchId, "b-1", "reply 1");
    b.chat(matchId, "b-2", "reply 2");
    await expectRelayed(b, a, matchId, "b-1", "reply 1");
    await expectRelayed(b, a, matchId, "b-2", "reply 2");

    // Relaying changes no state on either side.
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
    await runInDurableObject(stub, (_instance, state) => {
      for (const client of [a, b]) {
        const [ws] = state.getWebSockets(client.session.sessionId) as [WebSocket];
        expect(readAttachment(ws)).toMatchObject({ state: "MATCHED", matchId });
      }
    });
  });

  it("never delivers a pair's messages to a third client, matched or not", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const d = await connect(stub);
    const idle = await connect(stub);
    const ab = await pair(a, b);
    const cd = await pair(c, d);

    a.chat(ab, "m1", "for b only");
    await expectRelayed(a, b, ab, "m1", "for b only");
    c.chat(cd, "m2", "for d only");
    await expectRelayed(c, d, cd, "m2", "for d only");

    // Naming another pair's match id routes nothing there.
    a.chat(cd, "m3", "trying to reach c/d");
    expect(await a.next()).toEqual(staleMatch("m3"));
    await settle();
    expect([b.frames, c.frames, d.frames, idle.frames]).toEqual([[], [], [], []]);
  });

  it("rejects a stale or unknown matchId with stale_match and delivers nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    await pair(a, b);
    a.chat("6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69", "m1", "hi");
    expect(await a.next()).toEqual(staleMatch("m1"));
    await settle();
    expect(b.frames).toEqual([]);
  });

  // Protocol §5 rule 1: match-scoped events never get invalid_state; a sender without a current match
  // has no target, so the answer is stale_match.
  it("answers stale_match to senders that are not MATCHED (IDLE, WAITING)", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const idle = await connect(stub);
    const waiting = await connect(stub);
    waiting.send(JOIN);
    expect((await waiting.next()).type).toBe("queue.waiting");

    idle.chat(matchId, "i1", "hi");
    expect(await idle.next()).toEqual(staleMatch("i1"));
    waiting.chat(matchId, "w1", "hi");
    expect(await waiting.next()).toEqual(staleMatch("w1"));
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  it.each([
    ["too many code points", "x".repeat(LIMITS.messageMaxCodePoints + 1)],
    ["too many line breaks", "a\n".repeat(LIMITS.messageMaxLineBreaks + 1)],
    ["only invisible characters", "\u200b\u2060"],
    ["a bidi override", "abc\u202edef"],
    ["a bidi isolate", "\u2066hidden\u2069"],
    ["a C0 control", "bell\u0007"],
  ])(
    "rejects text with %s as message_invalid, keeps the socket open, delivers nothing",
    async (_name, text) => {
      const stub = freshCoordinator();
      const a = await connect(stub);
      const b = await connect(stub);
      const matchId = await pair(a, b);

      a.chat(matchId, "bad", text);
      expect(await a.next()).toEqual({
        v: 7,
        type: "error",
        code: "message_invalid",
        fatal: false,
        rejected: "chat.send",
        clientMsgId: "bad",
      });
      await settle();
      expect(b.frames).toEqual([]);

      // The socket and the chat survive: the next valid message is relayed.
      a.chat(matchId, "good", "ok");
      await expectRelayed(a, b, matchId, "good", "ok");
    },
  );

  it("accepts text exactly at the limits", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const longest = "😀".repeat(LIMITS.messageMaxCodePoints);
    const tallest = `${"a\n".repeat(LIMITS.messageMaxLineBreaks)}a`;
    a.chat(matchId, "long", longest);
    await expectRelayed(a, b, matchId, "long", longest);
    a.chat(matchId, "tall", tallest);
    await expectRelayed(a, b, matchId, "tall", tallest);
  });

  it("rejects an oversized frame with frame_too_large and delivers nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.chat(matchId, "huge", "x".repeat(LIMITS.frameMaxBytes));
    expect(await a.next()).toEqual({ v: 7, type: "error", code: "frame_too_large", fatal: false });
    await settle();
    expect(b.frames).toEqual([]);
    a.chat(matchId, "after", "still here");
    await expectRelayed(a, b, matchId, "after", "still here");
  });

  it("rejects extra fields (e.g. a client-chosen destination) as invalid_event", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(
      JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "m", text: "hi", to: "x" }),
    );
    expect(await a.next()).toMatchObject({ code: "invalid_event", rejected: "chat.send" });
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("delivers nothing after the partner closed", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await b.close();
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });

    a.chat(matchId, "late", "anyone there?");
    expect(await a.next()).toEqual(staleMatch("late"));
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("delivers nothing to a partner whose socket is closing before its close event runs", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      wsB.close(CloseCode.normal, "closing");
      expect(wsB.readyState).not.toBe(WebSocket.OPEN);
      await instance.webSocketMessage(
        wsA,
        JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "ghost", text: "hi" }),
      );
    });
    expect(await a.next()).toEqual(staleMatch("ghost"));
    await b.closed;
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    await settle();
    expect(b.frames).toEqual([]);
  });

  // From the PR #50 post-merge review: an OPEN partner with an unreadable attachment used to leave the
  // sender MATCHED, answering every send with stale_match and never ending the chat.
  it("ends the chat when the partner's attachment is unreadable: chat.ended once, then stale_match", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await runInDurableObject(stub, (_instance, state) => {
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      wsB.serializeAttachment({ junk: true });
    });
    a.chat(matchId, "m1", "hello?");
    expect(await a.next()).toEqual({
      v: 7,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });
    expect(await a.next()).toEqual(staleMatch("m1"));
    expect(await b.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(b.frames).toEqual([]);
    expect(JSON.stringify(errors.mock.calls)).toContain("attachment_unreadable");

    a.chat(matchId, "m2", "still there?");
    expect(await a.next()).toEqual(staleMatch("m2"));
    await settle();
    expect(a.frames).toEqual([]);
    expect(
      await runInDurableObject(stub, (_instance, state) => {
        const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
        return readAttachment(wsA);
      }),
    ).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  it("ends the chat when the partner's socket is OPEN, marked ended, but still paired in memory", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    // Memory and attachment disagree (the attachment says ended, memory still pairs b with a).
    await runInDurableObject(stub, (_instance, state) => {
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      markEnded(wsB);
      expect(wsB.readyState).toBe(WebSocket.OPEN);
    });
    a.chat(matchId, "ghost", "hi");
    expect(await a.next()).toEqual({
      v: 7,
      type: "chat.ended",
      matchId,
      reason: "partner_disconnected",
    });
    expect(await a.next()).toEqual(staleMatch("ghost"));
    expect(await b.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(b.frames).toEqual([]);
    expect(JSON.stringify(errors.mock.calls)).toContain("ended_socket_still_matched");
    await settle();
    expect(a.frames).toEqual([]);
  });

  it("answers a chat.send that fails unexpectedly with internal_error carrying its clientMsgId", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      // The frame's own limit bookkeeping (I-20) reads the attachment first; fail from the next read on,
      // inside the chat.send handling.
      const real = (instance as unknown as { liveAttachment: (ws: WebSocket) => unknown })
        .liveAttachment;
      let reads = 0;
      vi.spyOn(
        instance as unknown as { liveAttachment: (ws: WebSocket) => unknown },
        "liveAttachment",
      ).mockImplementation(function (this: unknown, ws: WebSocket) {
        reads += 1;
        if (reads > 1) throw new Error("boom");
        return real.call(this, ws);
      });
      await instance.webSocketMessage(
        wsA,
        JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "m-x", text: "secret" }),
      );
    });
    expect(await a.next()).toEqual({
      v: 7,
      type: "error",
      code: "internal_error",
      fatal: false,
      rejected: "chat.send",
      clientMsgId: "m-x",
    });
    expect(JSON.stringify(errors.mock.calls)).not.toContain("secret");
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("never lets a replaced connection's old socket send into the match", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    // Keep the old server-side socket of a, then replace the connection.
    let oldA: WebSocket | undefined;
    await runInDurableObject(stub, (_instance, state) => {
      [oldA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
    });
    const a2 = await connect(stub, a.session);
    expect(await a.next()).toMatchObject({ type: "error", code: "session_replaced" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });

    // A frame that still arrives on the old socket is ignored: no answer, no delivery.
    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance) => {
      if (!oldA) throw new Error("no old socket");
      await instance.webSocketMessage(
        oldA,
        JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "old", text: "hi" }),
      );
    });
    // The new connection starts IDLE: the old match is stale for it too.
    a2.chat(matchId, "new", "hi");
    expect(await a2.next()).toEqual(staleMatch("new"));
    await settle();
    expect([a.frames, a2.frames, b.frames]).toEqual([[], [], []]);
  });
});

describe("no message bodies at rest or in logs (relay)", () => {
  it("keeps relayed and rejected text out of attachments, storage and logs", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const marker = "PRIVATE-RELAYED-BODY-41c9";
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.chat(matchId, "m1", marker);
    await expectRelayed(a, b, matchId, "m1", marker);
    b.chat(matchId, "m2", `${marker} back`);
    await expectRelayed(b, a, matchId, "m2", `${marker} back`);
    a.chat(matchId, "m3", `${marker}\u202e`); // rejected
    expect((await a.next()).type).toBe("error");
    a.chat("6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69", "m4", marker); // stale
    expect((await a.next()).type).toBe("error");

    await runInDurableObject(stub, async (_instance, state) => {
      for (const ws of state.getWebSockets()) {
        expect(JSON.stringify(ws.deserializeAttachment())).not.toContain(marker);
      }
      expect(JSON.stringify([...(await state.storage.list()).entries()])).not.toContain(marker);
      const tables = state.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .map((row) => row.name)
        .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_"));
      // The only table is the per-session limit state (I-20): counters and timestamps only.
      expect(tables).toEqual(["session_limits"]);
      const limitRows = JSON.stringify(
        state.storage.sql.exec("SELECT * FROM session_limits").toArray(),
      );
      expect(limitRows).not.toContain(marker);
    });

    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(logged).not.toContain(marker);
  });
});
