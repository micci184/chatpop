import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  type ConnectionAttachment,
  readAttachment,
  writeAttachment,
} from "../../../src/server/durable-objects/connection";
import { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { earliestChatEnd, type MatchingState } from "../../../src/server/matching";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Timed chat (TIMER-02, docs/protocol.md §11) over real sockets and the real Durable Object alarm, on a
// fresh Coordinator instance per test.
//
// Clock-independent like expiry.test.ts: a chat's end is moved into the past inside the Coordinator
// (`expireChatNow`) and the alarm is run with `runDurableObjectAlarm`. Only the test that proves the stored
// alarm fires on its own waits for it, with a shortened chat length.

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":7,"type":"queue.join"}';
const SECRET_TEXT = "expiry-body-must-never-be-stored";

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

  async next(timeoutMs = 2_000): Promise<ServerEvent> {
    const deadline = Date.now() + timeoutMs;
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
    this.send(JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId, text }));
  }

  leave(matchId: string): void {
    this.send(JSON.stringify({ v: 7, type: "chat.leave", matchId }));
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
  return env.MATCHING_COORDINATOR.getByName(`chat-timer-test-${Date.now()}-${++instances}`);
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

const ended = (matchId: string, reason: string) => ({ v: 7, type: "chat.ended", matchId, reason });

function stale(rejected: string, extra: Record<string, unknown> = {}) {
  return { v: 7, type: "error", code: "stale_match", fatal: false, rejected, ...extra };
}

function scheduledAlarm(stub: Stub): Promise<number | null> {
  return runInDurableObject(stub, (_instance, state) => state.storage.getAlarm());
}

/** Shorten the chat length of this instance only (before pairing). */
function setChatDuration(stub: Stub, ms: number): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.chatDurationMs = ms;
  });
}

/**
 * Let the chat `matchId` pass its end now, as the Coordinator sees it: in memory (what the alarm and every
 * frame read) and, unless `memoryOnly`, in both attachments (what a hibernation restore rebuilds memory
 * from). The scheduled alarm is left as it is.
 */
function expireChatNow(stub: Stub, matchId: string, at = Date.now() - 1): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance, state) => {
    const internal = instance as unknown as {
      matching: MatchingState<WebSocket>;
      nextChatEnd: number | null;
    };
    const records = new Map(internal.matching.records);
    for (const [ws, record] of records) {
      if (record.matchId === matchId) records.set(ws, { ...record, endsAt: at });
    }
    internal.matching = { ...internal.matching, records };
    // The Coordinator caches the earliest chat end on every commit; keep it in step.
    internal.nextChatEnd = earliestChatEnd(internal.matching);
    for (const ws of state.getWebSockets()) {
      const current = readAttachment(ws);
      if (current?.matchId === matchId) writeAttachment(ws, { ...current, endsAt: at });
    }
  });
}

const REAL_ALARM_MS = 1_500;
const REAL_ALARM_WAIT_MS = REAL_ALARM_MS + 5_000;

describe("match.found", () => {
  it("carries endsAt = serverNow + chatDurationMs, the same for both, stored and armed", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    const before = Date.now();
    b.send(JOIN);
    expect((await b.next()).type).toBe("queue.waiting");
    const fb = (await b.next()) as { endsAt: number; serverNow: number; matchId: string };
    const fa = (await a.next()) as { endsAt: number; serverNow: number; matchId: string };
    expect(fa.endsAt).toBe(fb.endsAt);
    expect(fa.serverNow).toBe(fb.serverNow);
    expect(fb.endsAt).toBe(fb.serverNow + LIMITS.chatDurationMs);
    expect(fb.serverNow).toBeGreaterThanOrEqual(before);
    expect(fb.serverNow).toBeLessThanOrEqual(Date.now());
    expect(await attachment(stub, a)).toMatchObject({ state: "MATCHED", endsAt: fb.endsAt });
    expect(await attachment(stub, b)).toMatchObject({ state: "MATCHED", endsAt: fb.endsAt });
    // The chat's end comes before both sessions' expiries, so it is the next deadline.
    expect(await scheduledAlarm(stub)).toBe(fb.endsAt);
  });
});

describe("expiry by the alarm", () => {
  it("ends an idle pair from the real alarm: both get chat.ended{expired} once, then ENDED", async () => {
    const stub = freshCoordinator();
    await setChatDuration(stub, REAL_ALARM_MS);
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    expect(await a.next(REAL_ALARM_WAIT_MS)).toEqual(ended(matchId, "expired"));
    expect(await b.next()).toEqual(ended(matchId, "expired"));
    for (const client of [a, b]) {
      expect(await attachment(stub, client)).toMatchObject({
        state: "ENDED",
        lastMatchId: matchId,
        matchId: null,
        endsAt: null,
      });
    }
    // A repeated or late alarm sends nothing more, and the alarm moves on to the sessions.
    await runDurableObjectAlarm(stub);
    await settle();
    expect(a.frames).toEqual([]);
    expect(b.frames).toEqual([]);
    expect(await scheduledAlarm(stub)).toBe(Math.min(a.session.expiresAt, b.session.expiresAt));
  });

  it("ends only the pairs that are due", async () => {
    const stub = freshCoordinator();
    const [a, b, c, d] = await Promise.all([1, 2, 3, 4].map(() => connect(stub)));
    const first = await pair(a as TestClient, b as TestClient);
    const second = await pair(c as TestClient, d as TestClient);
    await expireChatNow(stub, first);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await (a as TestClient).next()).toEqual(ended(first, "expired"));
    expect(await (b as TestClient).next()).toEqual(ended(first, "expired"));
    await settle();
    expect((c as TestClient).frames).toEqual([]);
    expect(await attachment(stub, c as TestClient)).toMatchObject({ matchId: second });
    const { endsAt } = (await attachment(stub, c as TestClient)) as ConnectionAttachment;
    expect(await scheduledAlarm(stub)).toBe(endsAt);
  });
});

describe("events at or after endsAt, before the alarm ran", () => {
  const frames: [string, (matchId: string) => string, ReturnType<typeof stale> | null][] = [
    [
      "chat.send",
      (matchId) =>
        JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "m-1", text: SECRET_TEXT }),
      stale("chat.send", { clientMsgId: "m-1" }),
    ],
    [
      "chat.typing",
      (matchId) => JSON.stringify({ v: 7, type: "chat.typing", matchId, typing: true }),
      stale("chat.typing"),
    ],
    [
      "chat.react",
      (matchId) =>
        JSON.stringify({
          v: 7,
          type: "chat.react",
          matchId,
          clientReactionId: "r-1",
          reaction: "pop",
        }),
      stale("chat.react", { clientReactionId: "r-1" }),
    ],
    [
      "chat.leave",
      (matchId) => JSON.stringify({ v: 7, type: "chat.leave", matchId }),
      stale("chat.leave"),
    ],
  ];

  it.each(frames)(
    "%s: the chat ends first (expired), then stale_match; nothing relayed",
    async (_t, frame, reply) => {
      const stub = freshCoordinator();
      const a = await connect(stub);
      const b = await connect(stub);
      const matchId = await pair(a, b);
      await expireChatNow(stub, matchId);
      a.send(frame(matchId));
      expect(await a.next()).toEqual(ended(matchId, "expired"));
      expect(await a.next()).toEqual(reply);
      expect(await b.next()).toEqual(ended(matchId, "expired"));
      await settle();
      expect(a.frames).toEqual([]);
      expect(b.frames).toEqual([]);
      // The alarm finds nothing left to end.
      await runDurableObjectAlarm(stub);
      await settle();
      expect(a.frames).toEqual([]);
      expect(b.frames).toEqual([]);
    },
  );

  it("chat.block and chat.report target the expired chat as the last match", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await expireChatNow(stub, matchId);
    a.send(JSON.stringify({ v: 7, type: "chat.report", matchId, reason: "spam" }));
    expect(await a.next()).toEqual(ended(matchId, "expired"));
    expect(await a.next()).toEqual({ v: 7, type: "chat.reported", matchId });
    a.send(JSON.stringify({ v: 7, type: "chat.block", matchId }));
    expect(await a.next()).toEqual({ v: 7, type: "chat.blocked", matchId });
    expect(await b.next()).toEqual(ended(matchId, "expired"));
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("delivers a message sent just before endsAt, then ends the chat", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "m-1", text: "hello" }));
    expect(await a.next()).toMatchObject({ type: "chat.ack", clientMsgId: "m-1" });
    expect(await b.next()).toMatchObject({ type: "chat.message", text: "hello" });
    await expireChatNow(stub, matchId);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(ended(matchId, "expired"));
    expect(await b.next()).toEqual(ended(matchId, "expired"));
  });
});

describe("other endings crossing the expiry", () => {
  it("leave before the alarm: left / partner_left only, never also expired", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: 7, type: "chat.leave", matchId }));
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    await runDurableObjectAlarm(stub);
    await settle();
    expect(a.frames).toEqual([]);
    expect(b.frames).toEqual([]);
  });

  it("close before the alarm: partner_disconnected only, never also expired", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await expireChatNow(stub, matchId, Date.now() + 60_000);
    await a.close();
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    await expireChatNow(stub, matchId);
    await runDurableObjectAlarm(stub);
    await settle();
    expect(b.frames).toEqual([]);
  });

  it("session expiry due with the chat end: the session ends it first, one chat.ended each", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await expireChatNow(stub, matchId);
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets(a.session.sessionId)) {
        const current = readAttachment(ws);
        if (current) writeAttachment(ws, { ...current, sessionExpiresAt: Date.now() - 1 });
      }
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toMatchObject({ type: "error", code: "session_expired" });
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    await runDurableObjectAlarm(stub);
    await settle();
    expect(b.frames).toEqual([]);
  });
});

describe("hibernation restore", () => {
  it("keeps endsAt on both sides and the alarm; the alarm still ends the chat", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const { endsAt } = (await attachment(stub, a)) as ConnectionAttachment;
    const restored = await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) =>
      instance.restoreConnections(),
    );
    expect(restored).toEqual([
      expect.objectContaining({ state: "MATCHED", matchId, endsAt }),
      expect.objectContaining({ state: "MATCHED", matchId, endsAt }),
    ]);
    expect(await scheduledAlarm(stub)).toBe(endsAt);
  });

  it("ends a chat whose end passed while the object was hibernating", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await expireChatNow(stub, matchId);
    // A new instance rebuilds memory from the attachments only, as after hibernation.
    await runInDurableObject<MatchingCoordinator, void>(stub, async (_instance, state) => {
      const fresh = new MatchingCoordinator(state, env);
      fresh.restoreConnections();
      await fresh.alarm();
    });
    expect(await a.next()).toEqual(ended(matchId, "expired"));
    expect(await b.next()).toEqual(ended(matchId, "expired"));
  });

  it("ends a restored pair whose sides disagree on endsAt instead of keeping it", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets(a.session.sessionId)) {
        const current = readAttachment(ws);
        if (current?.endsAt) writeAttachment(ws, { ...current, endsAt: current.endsAt + 1 });
      }
    });
    const restored = await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) =>
      instance.restoreConnections(),
    );
    expect(restored).not.toContainEqual(expect.objectContaining({ state: "MATCHED" }));
    for (const client of [a, b]) {
      expect(await attachment(stub, client)).toMatchObject({
        state: "ENDED",
        lastMatchId: matchId,
      });
    }
  });
});

describe("privacy", () => {
  it("keeps no message body in attachments after an expiry", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(
      JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "m-1", text: SECRET_TEXT }),
    );
    expect((await b.next()).type).toBe("chat.message");
    await expireChatNow(stub, matchId);
    await runDurableObjectAlarm(stub);
    const raw = await runInDurableObject(stub, (_instance, state) =>
      JSON.stringify(state.getWebSockets().map((ws) => ws.deserializeAttachment())),
    );
    expect(raw).not.toContain(SECRET_TEXT);
  });
});
