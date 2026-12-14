import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  type ConnectionAttachment,
  readAttachment,
  writeAttachment,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { earliestQueueExpiry, type MatchingState } from "../../../src/server/matching";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Expiry and cleanup (I-12) over real sockets and the real Durable Object alarm, on a fresh Coordinator
// instance per test.
//
// Clock-independent by design: a slow CI runner must not change the outcome. Deadlines are moved into the
// past inside the Coordinator (`expireSessionNow`, `expireQueueEntryNow`) and the alarm is run with
// `runDurableObjectAlarm`, instead of issuing sessions a few hundred ms before their expiry and waiting.
// Only the two tests that prove the stored alarm fires on its own wait for it, with a margin of seconds
// between the deadline and the assertions made before it.

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":11,"type":"queue.join"}';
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
    this.send(JSON.stringify({ v: 11, type: "chat.send", matchId, clientMsgId, text }));
  }

  leave(matchId: string): void {
    this.send(JSON.stringify({ v: 11, type: "chat.leave", matchId }));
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
  return env.MATCHING_COORDINATOR.getByName(`expiry-test-${Date.now()}-${++instances}`);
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
  expect(await a.next()).toEqual({ v: 11, type: "match.found", matchId, partner: {} });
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

const ended = (matchId: string, reason: string) => ({ v: 11, type: "chat.ended", matchId, reason });

const CANCEL = '{"v":11,"type":"queue.cancel"}';
const LEFT_EXPIRED = { v: 11, type: "queue.left", reason: "expired" };
const SESSION_EXPIRED = { v: 11, type: "error", code: "session_expired", fatal: true };

/** Shorten the queue timeout of this instance only, so its real alarm fires within the test. */
function setQueueTimeout(stub: Stub, ms: number): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.queueTimeoutMs = ms;
  });
}

function scheduledAlarm(stub: Stub): Promise<number | null> {
  return runInDurableObject(stub, (_instance, state) => state.storage.getAlarm());
}

/** Raw attachments of every socket the instance still holds (live or ended marker). */
function rawAttachments(stub: Stub, client: TestClient): Promise<unknown[]> {
  return runInDurableObject(stub, (_instance, state) =>
    state.getWebSockets(client.session.sessionId).map((ws) => ws.deserializeAttachment()),
  );
}

/** A session that expires `ms` from now (seconds or more: connecting must never race it). */
const expiringSession = (ms: number) => newSession(Date.now() - LIMITS.sessionTtlMs + ms);

/**
 * Let the client's session expire now, as the Coordinator sees it: it reads `sessionExpiresAt` from the
 * live attachment (alarm and every frame). The scheduled alarm is left as it is; run it with
 * `runDurableObjectAlarm`.
 */
function expireSessionNow(stub: Stub, client: TestClient): Promise<void> {
  return runInDurableObject(stub, (_instance, state) => {
    for (const ws of state.getWebSockets(client.session.sessionId)) {
      const current = readAttachment(ws);
      if (current) writeAttachment(ws, { ...current, sessionExpiresAt: Date.now() - 1 });
    }
  });
}

/**
 * Let the client's queue entry pass its deadline now, in memory (what the alarm and matching read) and in
 * the attachment (what a hibernation restore rebuilds memory from). The scheduled alarm is left as it is.
 */
function expireQueueEntryNow(stub: Stub, client: TestClient): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance, state) => {
    const at = Date.now() - 1;
    const internal = instance as unknown as {
      matching: MatchingState<WebSocket>;
      nextQueueExpiry: number | null;
    };
    const records = new Map(internal.matching.records);
    for (const [ws, record] of records) {
      if (record.sessionId === client.session.sessionId && record.state === "WAITING") {
        records.set(ws, { ...record, queueExpiresAt: at });
      }
    }
    internal.matching = { ...internal.matching, records };
    // The Coordinator caches the earliest queue deadline on every commit; keep it in step.
    internal.nextQueueExpiry = earliestQueueExpiry(internal.matching);
    for (const ws of state.getWebSockets(client.session.sessionId)) {
      const current = readAttachment(ws);
      if (current?.state === "WAITING") writeAttachment(ws, { ...current, queueExpiresAt: at });
    }
  });
}

/** Time for the real alarm in the two tests that wait for it: assertions before it take far less. */
const REAL_ALARM_MS = 1_500;
const REAL_ALARM_WAIT_MS = REAL_ALARM_MS + 5_000;

describe("queue timeout", () => {
  it("sends queue.left{expired} from the real alarm and returns the waiter to IDLE", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, REAL_ALARM_MS);
    const a = await connect(stub);
    a.send(JOIN);
    const waiting = await a.next();
    expect(waiting.type).toBe("queue.waiting");
    const { expiresAt } = waiting as { expiresAt: number };
    expect(await scheduledAlarm(stub)).toBe(expiresAt);
    expect(await attachment(stub, a)).toMatchObject({
      state: "WAITING",
      queueExpiresAt: expiresAt,
    });

    // No manual trigger: the alarm fires on its own.
    expect(await a.next(REAL_ALARM_WAIT_MS)).toEqual(LEFT_EXPIRED);
    expect(Date.now()).toBeGreaterThanOrEqual(expiresAt);
    expect(await attachment(stub, a)).toMatchObject({
      state: "IDLE",
      waitingSince: null,
      queueExpiresAt: null,
    });
    // Re-armed for the next deadline: the session expiry.
    expect(await scheduledAlarm(stub)).toBe(a.session.expiresAt);
  });

  it("is idempotent: a repeated or late alarm sends nothing more", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    await expireQueueEntryNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(LEFT_EXPIRED);
    await runDurableObjectAlarm(stub);
    await runDurableObjectAlarm(stub);
    await settle();
    expect(a.frames).toEqual([]);
    expect(await attachment(stub, a)).toMatchObject({ state: "IDLE" });
  });

  it("lets the expired waiter join again with a fresh deadline", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    await expireQueueEntryNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(LEFT_EXPIRED);
    // A queue timeout counts as leaving the queue: the requeue cooldown applies (I-20).
    a.send(JOIN);
    const cooling = (await a.next()) as { code: string; retryAfterMs: number };
    expect(cooling).toMatchObject({ type: "error", code: "rate_limited", rejected: "queue.join" });
    expect(cooling.retryAfterMs).toBeLessThanOrEqual(LIMITS.requeueCooldownMs);
    await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
      instance.rateLimits = { ...instance.rateLimits, requeueCooldownMs: 0 };
    });
    a.send(JOIN);
    const again = (await a.next()) as { type: string; expiresAt: number };
    expect(again.type).toBe("queue.waiting");
    expect(again.expiresAt).toBeGreaterThan(Date.now() + 50_000);
    expect(await scheduledAlarm(stub)).toBe(again.expiresAt);
  });

  it("re-arms for the next earliest deadline after each run (queue, then session)", async () => {
    const stub = freshCoordinator();
    // Deadlines in this order: waiter's queue entry, idle's session, waiter's session (full TTL).
    await setQueueTimeout(stub, 60_000);
    const idle = await connect(stub, await expiringSession(10 * 60_000));
    const waiter = await connect(stub);
    // Before the join the earliest deadline is idle's session expiry.
    expect(await scheduledAlarm(stub)).toBe(idle.session.expiresAt);
    waiter.send(JOIN);
    const { expiresAt } = (await waiter.next()) as { expiresAt: number };
    expect(await scheduledAlarm(stub)).toBe(expiresAt);

    await expireQueueEntryNow(stub, waiter);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await waiter.next()).toEqual(LEFT_EXPIRED);
    expect(await scheduledAlarm(stub)).toBe(idle.session.expiresAt);

    await expireSessionNow(stub, idle);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await idle.next()).toEqual(SESSION_EXPIRED);
    expect(await idle.closed).toEqual({
      code: CloseCode.sessionInvalid,
      reason: "session_expired",
    });
    expect(await scheduledAlarm(stub)).toBe(waiter.session.expiresAt);
  });

  it("drops a cancelled entry's deadline from the alarm", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    a.send(JOIN);
    const { expiresAt } = (await a.next()) as { expiresAt: number };
    expect(await scheduledAlarm(stub)).toBe(expiresAt);
    a.send(CANCEL);
    expect(await a.next()).toEqual({ v: 11, type: "queue.left", reason: "cancelled" });
    expect(await scheduledAlarm(stub)).toBe(a.session.expiresAt);
  });

  it("clears the alarm when no connection and no saved limit state is left", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    expect(await scheduledAlarm(stub)).toBe(a.session.expiresAt);
    await a.close();
    await settle();
    // The session's limit state is saved for its next connection (I-20) and purged by the same alarm.
    const purgeAt = await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql
        .exec<{ at: number }>("SELECT MIN(purge_at) AS at FROM session_limits")
        .one(),
    );
    expect(purgeAt.at).toBeLessThan(a.session.expiresAt);
    expect(await scheduledAlarm(stub)).toBe(purgeAt.at);
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec("UPDATE session_limits SET purge_at = ?", Date.now() - 1);
    });
    await runDurableObjectAlarm(stub);
    expect(await scheduledAlarm(stub)).toBeNull();
    const rows = await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("SELECT * FROM session_limits").toArray(),
    );
    expect(rows).toEqual([]);
  });

  it("answers a frame after the deadline as if the alarm had run: cancel → expired, then invalid_state", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    // Emulate an alarm that has not run yet, then let the deadline pass.
    await runInDurableObject(stub, (_instance, state) => state.storage.deleteAlarm());
    await expireQueueEntryNow(stub, a);
    expect(a.frames).toEqual([]);
    a.send(CANCEL);
    expect(await a.next()).toEqual(LEFT_EXPIRED);
    expect(await a.next()).toEqual({
      v: 11,
      type: "error",
      code: "invalid_state",
      fatal: false,
      rejected: "queue.cancel",
    });
    // The frame re-armed the alarm for what is left: the session expiry.
    expect(await scheduledAlarm(stub)).toBe(a.session.expiresAt);
  });

  it("never matches a waiter past its deadline, even before the alarm ran", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    const b = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    await runInDurableObject(stub, (_instance, state) => state.storage.deleteAlarm());
    await expireQueueEntryNow(stub, a);
    b.send(JOIN);
    expect(await a.next()).toEqual(LEFT_EXPIRED);
    expect((await b.next()).type).toBe("queue.waiting");
    await settle();
    expect(a.frames).toEqual([]);
    expect(b.frames).toEqual([]); // no match.found
    expect(await attachment(stub, b)).toMatchObject({ state: "WAITING" });
  });
});

// Hibernation is emulated by `restoreConnections()`, which discards memory and rebuilds it from the
// attachments, like the constructor after a wake-up. The alarm lives in storage and is not affected.
describe("hibernation restore", () => {
  it("keeps the waiter's deadline and the alarm; the alarm still expires it", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, REAL_ALARM_MS);
    const a = await connect(stub);
    a.send(JOIN);
    const { expiresAt } = (await a.next()) as { expiresAt: number };
    const restored = await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) =>
      instance.restoreConnections(),
    );
    expect(restored).toEqual([
      expect.objectContaining({ state: "WAITING", queueExpiresAt: expiresAt }),
    ]);
    expect(await scheduledAlarm(stub)).toBe(expiresAt);
    expect(await a.next(REAL_ALARM_WAIT_MS)).toEqual(LEFT_EXPIRED);
    expect(await attachment(stub, a)).toMatchObject({ state: "IDLE" });
  });

  it("expires a waiter whose deadline passed while the object was hibernating", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    a.send(JOIN);
    const { expiresAt } = (await a.next()) as { expiresAt: number };
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.setAlarm(expiresAt + 60_000),
    );
    // The deadline passes while the object hibernates: only the attachment survives, and it is past due.
    await expireQueueEntryNow(stub, a);
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) =>
      instance.restoreConnections(),
    );
    expect(a.frames).toEqual([]); // restoring changes nothing on the wire
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(LEFT_EXPIRED);
    expect(await scheduledAlarm(stub)).toBe(a.session.expiresAt);
  });
});

describe("session expiry in every state", () => {
  it("IDLE: session_expired / 4401 and the alarm is cleared", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    await expireSessionNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(SESSION_EXPIRED);
    expect(await a.closed).toEqual({ code: CloseCode.sessionInvalid, reason: "session_expired" });
    expect(await rawAttachments(stub, a)).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ sessionId: a.session.sessionId })]),
    );
    expect(await scheduledAlarm(stub)).toBeNull();
  });

  it("WAITING: leaves the queue with session_expired (no queue.left) and is never matched", async () => {
    const stub = freshCoordinator();
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    await expireSessionNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(SESSION_EXPIRED);
    expect(await a.closed).toEqual({ code: CloseCode.sessionInvalid, reason: "session_expired" });
    expect(await attachment(stub, a)).toBeNull();

    const b = await connect(stub);
    b.send(JOIN);
    expect((await b.next()).type).toBe("queue.waiting");
    await settle();
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "WAITING" });
  });

  it("MATCHED: ends the chat; the partner gets partner_disconnected once and stays ENDED", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await expireSessionNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(SESSION_EXPIRED);
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    await runDurableObjectAlarm(stub);
    await settle();
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  it("ENDED: drops the last match with the record; the former partner hears nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED", lastMatchId: matchId });

    await expireSessionNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(SESSION_EXPIRED);
    expect(await a.closed).toEqual({ code: CloseCode.sessionInvalid, reason: "session_expired" });
    // Whatever lingers of the socket carries no ids any more.
    const stored = JSON.stringify(await rawAttachments(stub, a));
    expect(stored).not.toContain(matchId);
    expect(stored).not.toContain(b.session.sessionId);
    await settle();
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  // Both orders of a frame racing the expiry, each forced: the frame reaches the object after the
  // deadline but before the alarm ran, or the alarm ran first and the frame meets a closed socket.
  it.each(["frame", "alarm"] as const)(
    "a frame racing the expiry gets session_expired either way (%s first)",
    async (first) => {
      const stub = freshCoordinator();
      const a = await connect(stub);
      await expireSessionNow(stub, a);
      if (first === "alarm") {
        expect(await runDurableObjectAlarm(stub)).toBe(true);
        await a.closed;
        expect(() => a.send(JOIN)).toThrow();
      } else {
        a.send(JOIN);
      }
      expect(await a.next()).toEqual(SESSION_EXPIRED);
      expect(await a.closed).toEqual({
        code: CloseCode.sessionInvalid,
        reason: "session_expired",
      });
      await runDurableObjectAlarm(stub);
      await settle();
      expect(a.frames).toEqual([]);
    },
  );
});

describe("orphan sweep", () => {
  it("ends a pair whose other side memory still holds although its socket is no longer live", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    // A missed close: b's attachment says ended, memory still pairs it.
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets(b.session.sessionId)) {
        ws.serializeAttachment({ av: 1, ended: true });
      }
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(ended(matchId, "partner_disconnected"));
    expect(await b.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
    await runDurableObjectAlarm(stub);
    await settle();
    expect(a.frames).toEqual([]);
  });
});

describe("no alarm busy loop", () => {
  it("ignores a past queueExpiresAt that only the attachment claims (deadline from memory)", async () => {
    const stub = freshCoordinator();
    const logged: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args) => logged.push(...args));
    const a = await connect(stub);
    // Inconsistency: the attachment says WAITING with a deadline in the past, memory says IDLE.
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets(a.session.sessionId)) {
        const current = readAttachment(ws) as ConnectionAttachment;
        const now = Date.now();
        ws.serializeAttachment({
          ...current,
          state: "WAITING",
          waitingSince: now - 1_000,
          queueExpiresAt: now - 500,
        });
      }
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    // Re-armed for the real next deadline, not in the past.
    expect(await scheduledAlarm(stub)).toBe(a.session.expiresAt);
    await settle();
    expect(a.frames).toEqual([]);
    expect(JSON.stringify(logged)).not.toContain("deadline_overdue");
  });

  it("pushes a deadline still due after a run back instead of re-arming in the past", async () => {
    const stub = freshCoordinator();
    const logged: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args) => logged.push(...args));
    await setQueueTimeout(stub, 60_000);
    const a = await connect(stub);
    a.send(JOIN);
    const { expiresAt } = (await a.next()) as { expiresAt: number };
    await runInDurableObject(stub, (instance, state) => {
      // Break the queue step so the due waiter survives the run (an invariant violation).
      Object.assign(instance, { expireQueue: () => {} });
      // Keep the real alarm from firing on its own; runDurableObjectAlarm runs it on demand below.
      return state.storage.setAlarm(expiresAt + 60_000);
    });
    await expireQueueEntryNow(stub, a);
    const before = Date.now();
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const rearmed = (await scheduledAlarm(stub)) as number;
    expect(rearmed).toBeGreaterThan(before);
    expect(rearmed).toBeLessThanOrEqual(Date.now() + 1_000);
    expect(JSON.stringify(logged)).toContain("deadline_overdue");
    expect(JSON.stringify(logged)).not.toContain(a.session.sessionId);

    // Once the step works again, the next run clears it.
    await runInDurableObject(stub, (instance) => {
      Reflect.deleteProperty(instance, "expireQueue");
    });
    await runDurableObjectAlarm(stub);
    expect(await a.next()).toEqual(LEFT_EXPIRED);
    expect(await scheduledAlarm(stub)).toBe(a.session.expiresAt);
  });
});

describe("privacy", () => {
  it("keeps no body, token or id of an expired connection in attachments, storage or logs", async () => {
    const stub = freshCoordinator();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => logged.push(...args));
    }
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const clientMsgId = "client-msg-id-never-stored-on-expiry";
    a.chat(matchId, clientMsgId);
    expect((await b.next()).type).toBe("chat.message");
    expect((await a.next()).type).toBe("chat.ack");
    await expireSessionNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual(SESSION_EXPIRED);
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));

    const stored = await runInDurableObject(stub, async (_instance, state) => ({
      attachments: JSON.stringify(state.getWebSockets().map((ws) => ws.deserializeAttachment())),
      keys: [...(await state.storage.list()).keys()],
    }));
    expect(stored.keys).toEqual([]);
    expect(stored.attachments).not.toContain(SECRET_TEXT);
    expect(stored.attachments).not.toContain(clientMsgId);
    // The expired side's socket keeps nothing; b keeps a as its last partner for block / report (I-10).
    expect(JSON.stringify(await rawAttachments(stub, a))).not.toContain(a.session.sessionId);
    const logs = JSON.stringify(logged);
    expect(logs).not.toContain(SECRET_TEXT);
    expect(logs).not.toContain(a.session.sessionId);
    expect(logs).not.toContain(b.session.sessionId);
  });
});

// Opening hours (HOURS-01): outside the window `queue.join` is refused; nothing already running is ended.

const HOUR_MS = 60 * 60_000;
const clock = (at: number) => new Date(at).toISOString().slice(11, 16);

/** A window in UTC that starts `startsInMs` from now (negative: it already started) and lasts `lengthMs`. */
function setOpeningHours(stub: Stub, startsInMs: number, lengthMs: number): Promise<void> {
  const opens = Date.now() + startsInMs;
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.openingHours = {
      utcOffsetMinutes: 0,
      opens: clock(opens),
      closes: clock(opens + lengthMs),
    };
  });
}

describe("opening hours", () => {
  it("refuses queue.join while closed, with the time until opening, and keeps the connection", async () => {
    const stub = freshCoordinator();
    await setOpeningHours(stub, 2 * HOUR_MS, HOUR_MS);
    const a = await connect(stub);
    a.send(JOIN);
    const refused = (await a.next()) as { retryAfterMs: number };
    expect(refused).toMatchObject({
      v: 11,
      type: "error",
      code: "closed",
      fatal: false,
      rejected: "queue.join",
    });
    // The window starts at a whole minute within the two hours ahead.
    expect(refused.retryAfterMs).toBeGreaterThan(2 * HOUR_MS - 61_000);
    expect(refused.retryAfterMs).toBeLessThanOrEqual(2 * HOUR_MS);
    expect(await attachment(stub, a)).toMatchObject({ state: "IDLE" });

    // Once it is open the same connection joins as usual.
    await setOpeningHours(stub, -HOUR_MS, 2 * HOUR_MS);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
  });

  it("keeps a chat and a waiter that started while open, and refuses the next search", async () => {
    const stub = freshCoordinator();
    await setOpeningHours(stub, -HOUR_MS, 2 * HOUR_MS);
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const matchId = await pair(a, b);
    c.send(JOIN);
    expect((await c.next()).type).toBe("queue.waiting");

    await setOpeningHours(stub, 2 * HOUR_MS, HOUR_MS);
    a.chat(matchId, "m-1", "still here");
    expect(await b.next()).toMatchObject({ type: "chat.message", matchId, text: "still here" });
    expect((await a.next()).type).toBe("chat.ack");
    expect(await attachment(stub, c)).toMatchObject({ state: "WAITING" });

    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    b.send(JOIN);
    expect(await b.next()).toMatchObject({ type: "error", code: "closed", rejected: "queue.join" });
    await settle();
    expect(c.frames).toEqual([]);
  });
});
