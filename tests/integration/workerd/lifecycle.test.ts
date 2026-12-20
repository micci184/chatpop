import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  type ConnectionAttachment,
  readAttachment,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Chat lifecycle (I-10) over real sockets, on a fresh Coordinator instance per test: every end reason,
// exactly-once `chat.ended`, no message after the end, requeue, replacement, expiry and hibernation.

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":12,"type":"queue.join"}';
const SECRET_TEXT = "lifecycle-body-must-never-be-stored";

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

  chat(matchId: string, clientMsgId: string, text = SECRET_TEXT): void {
    this.send(JSON.stringify({ v: 12, type: "chat.send", matchId, clientMsgId, text }));
  }

  leave(matchId: string): void {
    this.send(JSON.stringify({ v: 12, type: "chat.leave", matchId }));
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
  return env.MATCHING_COORDINATOR.getByName(`lifecycle-test-${Date.now()}-${++instances}`);
}

/** Turn off the requeue cooldown (I-20) on this instance, for tests about something else. */
function disableCooldown(stub: Stub): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.rateLimits = { ...instance.rateLimits, requeueCooldownMs: 0 };
  });
}

async function newSession(issuedAt = Date.now()): Promise<Session> {
  return (await createSessionToken(TEST_SECRET, issuedAt, LIMITS.sessionTtlMs)).session;
}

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

/** Join `a` then `b` and return the match id both received. */
async function pair(a: TestClient, b: TestClient): Promise<string> {
  a.send(JOIN);
  expect((await a.next()).type).toBe("queue.waiting");
  b.send(JOIN);
  expect((await b.next()).type).toBe("queue.waiting");
  const found = await b.next();
  expect(found.type).toBe("match.found");
  const { matchId } = found as { matchId: string };
  expect(await a.next()).toEqual({ v: 12, type: "match.found", matchId, partner: {} });
  return matchId;
}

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

const ended = (matchId: string, reason: string) => ({ v: 12, type: "chat.ended", matchId, reason });

function stale(rejected: string, clientMsgId?: string) {
  return {
    v: 12,
    type: "error",
    code: "stale_match",
    fatal: false,
    rejected,
    ...(clientMsgId === undefined ? {} : { clientMsgId }),
  };
}

describe("chat.leave", () => {
  it("ends both sides: sender chat.ended{left}, partner chat.ended{partner_left}, both ENDED", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect(await attachment(stub, a)).toMatchObject({
      state: "ENDED",
      matchId: null,
      partnerSessionId: null,
      lastMatchId: matchId,
      lastPartnerSessionId: b.session.sessionId,
    });
    expect(await attachment(stub, b)).toMatchObject({
      state: "ENDED",
      lastMatchId: matchId,
      lastPartnerSessionId: a.session.sessionId,
    });
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  it("delivers no chat.message after chat.ended and rejects later sends and leaves as stale", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    // A message accepted before the leave arrives before chat.ended; everything after is stale.
    b.chat(matchId, "m1");
    a.leave(matchId);
    b.chat(matchId, "m2");
    b.leave(matchId);
    a.chat(matchId, "m3");

    expect((await a.next()).type).toBe("chat.message");
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await a.next()).toEqual(stale("chat.send", "m3"));

    expect((await b.next()).type).toBe("chat.ack");
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect(await b.next()).toEqual(stale("chat.send", "m2"));
    expect(await b.next()).toEqual(stale("chat.leave"));
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  // FAREWELL-01: the client sends its canned goodbye and the leave back to back on one socket.
  it("hands a goodbye sent right before the leave to the partner before chat.ended", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.chat(matchId, "bye", "Thanks for the chat! Bye");
    a.leave(matchId);

    expect(await b.next()).toMatchObject({
      type: "chat.message",
      matchId,
      text: "Thanks for the chat! Bye",
    });
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect((await a.next()).type).toBe("chat.ack");
    expect(await a.next()).toEqual(ended(matchId, "left"));
    await settle();
    expect([a.frames, b.frames]).toEqual([[], []]);
  });

  it("still ends the chat when the goodbye is refused", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    // The partner left first: the goodbye is stale, and the leave is too; the side is already ENDED.
    b.leave(matchId);
    expect(await b.next()).toEqual(ended(matchId, "left"));
    expect(await a.next()).toEqual(ended(matchId, "partner_left"));
    a.chat(matchId, "bye", "Thanks for the chat! Bye");
    a.leave(matchId);
    expect(await a.next()).toEqual(stale("chat.send", "bye"));
    expect(await a.next()).toEqual(stale("chat.leave"));
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED" });
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("is stale_match outside MATCHED (IDLE, WAITING) and changes nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const matchId = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";
    a.leave(matchId);
    expect(await a.next()).toEqual(stale("chat.leave"));
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    a.leave(matchId);
    expect(await a.next()).toEqual(stale("chat.leave"));
    expect((await attachment(stub, a))?.state).toBe("WAITING");
  });
});

describe("disconnects", () => {
  it("close: the partner gets partner_disconnected exactly once, even across a restore", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await a.close();

    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) => {
      instance.restoreConnections();
    });
    await settle();
    expect(b.frames).toEqual([]);
    b.leave(matchId);
    expect(await b.next()).toEqual(stale("chat.leave"));
  });

  it("error: the partner gets partner_disconnected once; the late close adds nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      await instance.webSocketError(ws, new Error("network failure"));
    });
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    expect(errors).toHaveBeenCalled();

    await a.close();
    await settle();
    expect(b.frames).toEqual([]);
    expect((await attachment(stub, b))?.state).toBe("ENDED");
  });

  it("leave then close: the partner gets partner_left only, never also partner_disconnected", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    await a.close();
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    await settle();
    expect(b.frames).toEqual([]);
    // b keeps its last match for block / report after the leaver disconnected.
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  it("replaced while MATCHED: one partner_disconnected; the old socket's late close adds nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    const a2 = await connect(stub, a.session);
    expect(await a.next()).toMatchObject({ type: "error", code: "session_replaced" });
    expect(await a.closed).toMatchObject({ code: CloseCode.sessionReplaced });
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));

    // The new connection starts IDLE and cannot act on the old match.
    a2.leave(matchId);
    expect(await a2.next()).toEqual(stale("chat.leave"));
    await settle();
    expect(b.frames).toEqual([]);
  });
});

describe("failures while committing a transition", () => {
  it("never leaves a pair half-ended when the leaver's attachment cannot be written", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      // Only the write that ends the chat fails; the frame's limit counters (I-20) are written fine.
      const write = wsA.serializeAttachment.bind(wsA);
      vi.spyOn(wsA, "serializeAttachment").mockImplementation((value) => {
        if ((value as { state?: string }).state === "ENDED") throw new Error("storage failure");
        write(value);
      });
      await instance.webSocketMessage(wsA, JSON.stringify({ v: 12, type: "chat.leave", matchId }));
    });

    // The partner is told once and is ENDED in its attachment; the leaver is closed, not left MATCHED.
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect(await a.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(a.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
    expect(JSON.stringify(errors.mock.calls)).toContain("attachment_write_failed");

    // A wake-up after hibernation cannot rebuild the pair.
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) => {
      instance.restoreConnections();
    });
    await settle();
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED" });
    b.leave(matchId);
    expect(await b.next()).toEqual(stale("chat.leave"));
  });

  it("ends a just-paired joiner whose attachment cannot be written; its partner is told it left", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    vi.spyOn(console, "error").mockImplementation(() => {});
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      // Only the write that pairs b fails; the frame's limit counters (I-20) are written fine.
      const write = wsB.serializeAttachment.bind(wsB);
      vi.spyOn(wsB, "serializeAttachment").mockImplementation((value) => {
        if ((value as { state?: string }).state === "MATCHED") throw new Error("storage failure");
        write(value);
      });
      await instance.webSocketMessage(wsB, JOIN);
    });

    const found = await a.next();
    expect(found.type).toBe("match.found");
    const { matchId } = found as { matchId: string };
    expect(await a.next()).toEqual(ended(matchId, "partner_disconnected"));
    expect(await b.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });
});

describe("session expiry while MATCHED", () => {
  it("closes the expired side with session_expired / 4401; the partner gets partner_disconnected once", async () => {
    const stub = freshCoordinator();
    const expiring = await newSession(Date.now() - LIMITS.sessionTtlMs + 500);
    const a = await connect(stub, expiring);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, expiring.expiresAt - Date.now() + 50)),
    );
    await runDurableObjectAlarm(stub); // no-op if the alarm already fired on its own
    expect(await a.next()).toEqual({ v: 12, type: "error", code: "session_expired", fatal: true });
    expect(await a.closed).toEqual({ code: CloseCode.sessionInvalid, reason: "session_expired" });
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    await settle();
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  it("makes an ENDED side re-verify: a queue.join after its session expired is session_expired", async () => {
    const stub = freshCoordinator();
    const expiring = await newSession(Date.now() - LIMITS.sessionTtlMs + 500);
    const a = await connect(stub, expiring);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));

    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, expiring.expiresAt - Date.now() + 50)),
    );
    // Whether the frame or the alarm gets there first, the answer is the same (if the alarm closed
    // the socket already, the join cannot even be sent).
    try {
      a.send(JOIN);
    } catch {
      // closed by the alarm
    }
    expect(await a.next()).toEqual({ v: 12, type: "error", code: "session_expired", fatal: true });
    expect(await a.closed).toEqual({ code: CloseCode.sessionInvalid, reason: "session_expired" });
    await settle();
    expect(b.frames).toEqual([]); // b was already ENDED: nothing more to tell it
  });
});

describe("after the end", () => {
  it("never starts a new chat on its own, and requeues on queue.join with a new matchId", async () => {
    const stub = freshCoordinator();
    await disableCooldown(stub);
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const matchId = await pair(a, b);
    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));

    // A new waiter does not pull the ENDED sides into a chat.
    c.send(JOIN);
    expect((await c.next()).type).toBe("queue.waiting");
    await settle();
    expect([a.frames, b.frames, c.frames]).toEqual([[], [], []]);

    // b searches again and is paired with the waiting c; its last match is forgotten.
    b.send(JOIN);
    expect((await b.next()).type).toBe("queue.waiting");
    const found = await b.next();
    expect(found.type).toBe("match.found");
    const next = (found as { matchId: string }).matchId;
    expect(next).not.toBe(matchId);
    expect(await c.next()).toEqual({ v: 12, type: "match.found", matchId: next, partner: {} });
    expect(await attachment(stub, b)).toMatchObject({
      state: "MATCHED",
      matchId: next,
      lastMatchId: null,
      lastPartnerSessionId: null,
    });
    // The old match id is dead for the new chat.
    b.chat(matchId, "old");
    expect(await b.next()).toEqual(stale("chat.send", "old"));
    await settle();
    expect(c.frames).toEqual([]);
  });

  it("keeps ENDED state across a hibernation restore, and a restored pair still ends normally", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const d = await connect(stub);
    const ab = await pair(a, b);
    const cd = await pair(c, d);
    a.leave(ab);
    expect(await a.next()).toEqual(ended(ab, "left"));
    expect(await b.next()).toEqual(ended(ab, "partner_left"));

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) => {
      instance.restoreConnections();
    });
    await settle();
    expect([a.frames, b.frames, c.frames, d.frames]).toEqual([[], [], [], []]);
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED", lastMatchId: ab });

    // The restored c–d pair still relays and ends exactly once.
    d.chat(cd, "m1", "hello");
    expect((await c.next()).type).toBe("chat.message");
    expect((await d.next()).type).toBe("chat.ack");
    await d.close();
    expect(await c.next()).toEqual(ended(cd, "partner_disconnected"));
    await settle();
    expect(c.frames).toEqual([]);
  });

  it("never keeps a message body in attachments or logs", async () => {
    const stub = freshCoordinator();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => logged.push(...args));
    }
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    // A distinctive id: a short one like "m1" can occur by chance inside random session ids.
    const clientMsgId = "client-msg-id-never-stored";
    a.chat(matchId, clientMsgId);
    expect((await b.next()).type).toBe("chat.message");
    expect((await a.next()).type).toBe("chat.ack");
    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));

    const stored = await runInDurableObject(stub, (_instance, state) =>
      JSON.stringify(state.getWebSockets().map((ws) => ws.deserializeAttachment())),
    );
    expect(stored).not.toContain(SECRET_TEXT);
    expect(stored).not.toContain(clientMsgId);
    expect(JSON.stringify(logged)).not.toContain(SECRET_TEXT);
  });
});
