import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import { buildConnectRequest } from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { SafetyLimits } from "../../../src/server/durable-objects/safety-store";
import type { RateLimitConfig } from "../../../src/server/security/rate-limit";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Blocking and abuse reporting (I-21) over real sockets, on a fresh Coordinator instance per test:
// re-pairing prevention, what a report stores, its limits, TTL purge through the alarm, and that
// nothing about blocks or reports is reachable from outside.

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":7,"type":"queue.join"}';
const SECRET_TEXT = "safety-body-must-never-be-stored";
const CLIENT_MSG_ID = "safety-client-msg-id-never-stored";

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

  block(matchId: string): void {
    this.send(JSON.stringify({ v: 7, type: "chat.block", matchId }));
  }

  report(matchId: string, reason = "harassment"): void {
    this.send(JSON.stringify({ v: 7, type: "chat.report", matchId, reason }));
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
/** A fresh instance without the requeue cooldown (I-20), so tests can search again at once. */
async function freshCoordinator(): Promise<Stub> {
  const stub = env.MATCHING_COORDINATOR.getByName(`safety-test-${Date.now()}-${++instances}`);
  await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.rateLimits = { ...instance.rateLimits, requeueCooldownMs: 0 };
  });
  return stub;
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

/** End `a`'s chat with `b` by `chat.leave`; both are `ENDED` afterwards. */
async function leave(a: TestClient, b: TestClient, matchId: string): Promise<void> {
  a.send(JSON.stringify({ v: 7, type: "chat.leave", matchId }));
  expect(await a.next()).toEqual(ended(matchId, "left"));
  expect(await b.next()).toEqual(ended(matchId, "partner_left"));
}

const ended = (matchId: string, reason: string) => ({ v: 7, type: "chat.ended", matchId, reason });
const blocked = (matchId: string) => ({ v: 7, type: "chat.blocked", matchId });
const reported = (matchId: string) => ({ v: 7, type: "chat.reported", matchId });

/**
 * Everything `client` receives before the answer to a ping that reaches the DO (not byte-identical to
 * the auto-responded heartbeat). The DO handles frames one at a time and each socket delivers in order,
 * so anything caused by earlier frames arrives before the pong: an empty result proves nothing else was
 * sent, without depending on timing.
 */
async function framesUntilPong(client: TestClient): Promise<ServerEvent[]> {
  client.send('{"type":"ping","v":7}');
  const before: ServerEvent[] = [];
  for (;;) {
    const event = await client.next();
    if (event.type === "pong") return before;
    before.push(event);
  }
}

interface BlockRow {
  blocker_session_id: string;
  blocked_session_id: string;
  created_at: number;
  expires_at: number;
}

interface ReportRow {
  id: string;
  created_at: number;
  expires_at: number;
  reason: string;
  match_id: string;
  reporter_session_id: string;
  reported_session_id: string;
}

/** User tables of the instance (the platform's own `_cf_*` / `sqlite_*` tables excluded). */
function tables(stub: Stub): Promise<string[]> {
  return runInDurableObject(stub, (_instance, state) =>
    state.storage.sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map((row) => row.name)
      .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_"))
      .sort(),
  );
}

function rows<T>(stub: Stub, table: "blocks" | "reports"): Promise<T[]> {
  return runInDurableObject(stub, (_instance, state) =>
    state.storage.sql.exec(`SELECT * FROM ${table} ORDER BY created_at`).toArray(),
  ) as Promise<T[]>;
}

/** Every stored row and attachment of the instance, as one string, for absence checks. */
function everythingStored(stub: Stub): Promise<string> {
  return runInDurableObject(stub, async (_instance, state) => {
    const dump: unknown[] = [];
    for (const name of ["blocks", "reports"]) {
      try {
        dump.push(state.storage.sql.exec(`SELECT * FROM ${name}`).toArray());
      } catch {
        // table not created
      }
    }
    dump.push([...(await state.storage.list()).entries()]);
    dump.push(state.getWebSockets().map((ws) => ws.deserializeAttachment()));
    return JSON.stringify(dump);
  });
}

function setRateLimits(stub: Stub, limits: Partial<RateLimitConfig>): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.rateLimits = { ...instance.rateLimits, ...limits };
  });
}

function setLimits(stub: Stub, limits: Partial<SafetyLimits>): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.safetyLimits = { ...instance.safetyLimits, ...limits };
  });
}

function scheduledAlarm(stub: Stub): Promise<number | null> {
  return runInDurableObject(stub, (_instance, state) => state.storage.getAlarm());
}

describe("chat.block", () => {
  it("during a chat: stores the block, ends the chat (partner sees partner_left), then acks", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.block(matchId);
    expect(await a.next()).toEqual(ended(matchId, "blocked"));
    expect(await a.next()).toEqual(blocked(matchId));
    // The blocked side cannot tell a block from a leave.
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));

    const stored = await rows<BlockRow>(stub, "blocks");
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      blocker_session_id: a.session.sessionId,
      blocked_session_id: b.session.sessionId,
      expires_at: a.session.expiresAt,
    });
    // The block's expiry is armed in the single alarm (here: no earlier deadline exists than a's
    // session expiry, which equals the block's).
    expect(await scheduledAlarm(stub)).toBe(Math.min(a.session.expiresAt, b.session.expiresAt));

    // Both are ENDED; the chat is over for good.
    a.send(JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "x1", text: "hi" }));
    expect(await a.next()).toMatchObject({ type: "error", code: "stale_match" });
    expect(await framesUntilPong(b)).toEqual([]);
  });

  it("after the chat ended: blocks the last partner without sending the partner anything", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await leave(b, a, matchId);

    a.block(matchId);
    expect(await a.next()).toEqual(blocked(matchId));
    // A repeated block is idempotent: acked again, stored once.
    a.block(matchId);
    expect(await a.next()).toEqual(blocked(matchId));
    expect(await framesUntilPong(b)).toEqual([]);
    expect(await rows<BlockRow>(stub, "blocks")).toHaveLength(1);
  });

  for (const order of ["blocker joins first", "blocked joins first"] as const) {
    it(`never pairs the two sessions again (${order}), but both still match others`, async () => {
      const stub = await freshCoordinator();
      const a = await connect(stub);
      const b = await connect(stub);
      const matchId = await pair(a, b);
      a.block(matchId);
      expect(await a.next()).toEqual(ended(matchId, "blocked"));
      expect(await a.next()).toEqual(blocked(matchId));
      expect(await b.next()).toEqual(ended(matchId, "partner_left"));

      const [first, second] = order === "blocker joins first" ? [a, b] : [b, a];
      first.send(JOIN);
      expect((await first.next()).type).toBe("queue.waiting");
      second.send(JOIN);
      expect((await second.next()).type).toBe("queue.waiting");
      expect(await framesUntilPong(first)).toEqual([]);
      expect(await framesUntilPong(second)).toEqual([]);

      // A third session pairs with one of them (random); the other keeps waiting.
      const c = await connect(stub);
      c.send(JOIN);
      expect((await c.next()).type).toBe("queue.waiting");
      const found = await c.next();
      expect(found.type).toBe("match.found");
      const received = [await framesUntilPong(a), await framesUntilPong(b)];
      expect(received.filter((events) => events.length > 0)).toEqual([[found]]);
    });
  }

  it("survives a new connection of the blocked session (reload / second tab)", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.block(matchId);
    expect(await a.next()).toEqual(ended(matchId, "blocked"));
    expect(await a.next()).toEqual(blocked(matchId));

    // b reconnects with the same session: the block is per session, not per connection.
    const b2 = await connect(stub, b.session);
    b2.send(JOIN);
    expect((await b2.next()).type).toBe("queue.waiting");
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    expect(await framesUntilPong(a)).toEqual([]);
    expect(await framesUntilPong(b2)).toEqual([]);
  });

  it("keeps at most blockMaxPerSession blocks per session, replacing the oldest", async () => {
    const stub = await freshCoordinator();
    await setLimits(stub, { blockMaxPerSession: 1 });
    const a = await connect(stub);
    const b = await connect(stub);
    const first = await pair(a, b);
    a.block(first);
    expect(await a.next()).toEqual(ended(first, "blocked"));
    expect(await a.next()).toEqual(blocked(first));
    expect(await b.next()).toEqual(ended(first, "partner_left"));
    const c = await connect(stub);
    const second = await pair(a, c);
    a.block(second);
    expect(await a.next()).toEqual(ended(second, "blocked"));
    expect(await a.next()).toEqual(blocked(second));

    const stored = await rows<BlockRow>(stub, "blocks");
    expect(stored.map((row) => row.blocked_session_id)).toEqual([c.session.sessionId]);
  });
});

describe("chat.report", () => {
  it("during a chat: stores exactly the documented fields, acks, and the chat goes on", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(
      JSON.stringify({
        v: 7,
        type: "chat.send",
        matchId,
        clientMsgId: CLIENT_MSG_ID,
        text: SECRET_TEXT,
      }),
    );
    expect((await a.next()).type).toBe("chat.ack");
    expect((await b.next()).type).toBe("chat.message");

    const before = Date.now();
    a.report(matchId, "spam");
    expect(await a.next()).toEqual(reported(matchId));
    expect(await framesUntilPong(b)).toEqual([]);

    const stored = await rows<ReportRow>(stub, "reports");
    expect(stored).toHaveLength(1);
    const row = stored[0] as ReportRow;
    expect(Object.keys(row).sort()).toEqual([
      "created_at",
      "expires_at",
      "id",
      "match_id",
      "reason",
      "reported_session_id",
      "reporter_session_id",
    ]);
    expect(row).toMatchObject({
      reason: "spam",
      match_id: matchId,
      reporter_session_id: a.session.sessionId,
      reported_session_id: b.session.sessionId,
    });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.id).not.toBe(matchId);
    expect(row.created_at).toBeGreaterThanOrEqual(before);
    expect(row.expires_at).toBe(row.created_at + LIMITS.reportTtlMs);

    // Never the conversation, a clientMsgId or the cookie token.
    const dump = await everythingStored(stub);
    expect(dump).not.toContain(SECRET_TEXT);
    expect(dump).not.toContain(CLIENT_MSG_ID);

    // The report did not end the chat.
    b.send(
      JSON.stringify({ v: 7, type: "chat.send", matchId, clientMsgId: "y1", text: "still here" }),
    );
    expect((await b.next()).type).toBe("chat.ack");
    expect((await a.next()).type).toBe("chat.message");
  });

  it("after the chat ended: reports the last partner; a repeat is acked but stored once", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await leave(b, a, matchId);

    a.report(matchId, "other");
    expect(await a.next()).toEqual(reported(matchId));
    a.report(matchId, "spam");
    expect(await a.next()).toEqual(reported(matchId));
    const stored = await rows<ReportRow>(stub, "reports");
    expect(stored.map((row) => row.reason)).toEqual(["other"]);
  });

  it("is limited per session: over reportRate the report is refused with rate_limited", async () => {
    const stub = await freshCoordinator();
    await setRateLimits(stub, { reportRate: { count: 1, windowMs: 60_000 } });
    const a = await connect(stub);
    const b = await connect(stub);
    const first = await pair(a, b);
    a.report(first);
    expect(await a.next()).toEqual(reported(first));
    // A repeat for the same match is acked before the limit and costs nothing.
    a.report(first, "spam");
    expect(await a.next()).toEqual(reported(first));
    await leave(a, b, first);

    // The limit is keyed by session (I-20 limit state): closing and reconnecting does not reset it.
    await a.close();
    const a2 = await connect(stub, a.session);
    const c = await connect(stub);
    const second = await pair(a2, c);
    a2.report(second);
    const refused = await a2.next();
    expect(refused).toMatchObject({
      type: "error",
      code: "rate_limited",
      fatal: false,
      rejected: "chat.report",
    });
    const { retryAfterMs } = refused as { retryAfterMs: number };
    expect(retryAfterMs).toBeGreaterThan(0);
    expect(retryAfterMs).toBeLessThanOrEqual(60_000);
    expect(await rows<ReportRow>(stub, "reports")).toHaveLength(1);
    // Another session is not affected.
    c.report(second);
    expect(await c.next()).toEqual(reported(second));
  });

  it("keeps at most reportMaxPerSession reports per reporter, replacing its own oldest", async () => {
    const stub = await freshCoordinator();
    await setLimits(stub, { reportMaxPerSession: 1 });
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const first = await pair(a, b);
    a.report(first, "spam");
    expect(await a.next()).toEqual(reported(first));
    b.report(first, "other");
    expect(await b.next()).toEqual(reported(first));
    await leave(a, b, first);
    const second = await pair(a, c);
    a.report(second, "harassment");
    expect(await a.next()).toEqual(reported(second));

    const stored = await rows<ReportRow>(stub, "reports");
    // a's older report made room for its newer one; b's report is untouched.
    expect(stored.map((row) => [row.reporter_session_id, row.match_id])).toEqual([
      [b.session.sessionId, first],
      [a.session.sessionId, second],
    ]);
  });

  it("at the total bound replaces the oldest report instead of refusing, logging only a category", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const stub = await freshCoordinator();
    await setLimits(stub, { reportMaxStored: 1 });
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.report(matchId);
    expect(await a.next()).toEqual(reported(matchId));
    expect(JSON.stringify(logged.mock.calls)).not.toContain("report_evicted");
    b.report(matchId);
    expect(await b.next()).toEqual(reported(matchId));

    const stored = await rows<ReportRow>(stub, "reports");
    expect(stored.map((row) => row.reporter_session_id)).toEqual([b.session.sessionId]);
    const logs = JSON.stringify(logged.mock.calls);
    expect(logs).toContain("report_evicted");
    expect(logs).not.toContain(a.session.sessionId);
    expect(logs).not.toContain(b.session.sessionId);
    expect(logs).not.toContain(matchId);
  });
});

describe("authorization", () => {
  it("only the current or last match can be blocked or reported (stale_match, nothing stored)", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const other = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";

    // IDLE: no target at all.
    a.block(other);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.block" });
    a.report(other);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.report" });

    // MATCHED: only the current match.
    const matchId = await pair(a, b);
    a.block(other);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.block" });
    a.report(other);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.report" });

    // After the next queue.join the last match is gone.
    await leave(a, b, matchId);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    a.report(matchId);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.report" });
    a.block(matchId);
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.block" });

    // Nothing was stored, not even the block / report tables (`session_limits` is I-20's).
    expect(await tables(stub)).toEqual(["session_limits"]);
  });

  it("exposes no HTTP path to reports or blocks; the DO answers only connect requests", async () => {
    for (const path of ["/api/reports", "/api/report", "/api/blocks", "/api/admin/reports"]) {
      for (const method of ["GET", "POST", "DELETE"]) {
        const res = await exports.default.fetch(
          new Request(`https://chatpop.test${path}`, { method }),
        );
        expect(res.status).toBe(404);
      }
    }
    const stub = await freshCoordinator();
    for (const url of ["https://coordinator.internal/reports", "https://coordinator.internal/"]) {
      const res = await stub.fetch(new Request(url));
      expect(res.status).toBe(404);
    }
  });
});

/** Move every row of `table` to `expires_at` = now - 1, so it is due without waiting for real time. */
function expireRows(stub: Stub, table: "blocks" | "reports"): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (_instance, state) => {
    state.storage.sql.exec(`UPDATE ${table} SET expires_at = ?`, Date.now() - 1);
  });
}

describe("retention", () => {
  // Clock-independent: rows are made due directly and the alarm is run with `runDurableObjectAlarm`.
  it("arms the alarm for a report's expires_at and deletes the report when it is due", async () => {
    const stub = await freshCoordinator();
    // Shorter than the session TTL, so the report is the earliest deadline; far from any test timing.
    await setLimits(stub, { reportTtlMs: 60 * 60_000 });
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.report(matchId);
    expect(await a.next()).toEqual(reported(matchId));
    // End the chat, so its `endsAt` (TIMER-02) is not the earliest deadline.
    await leave(a, b, matchId);

    const [row] = await rows<ReportRow>(stub, "reports");
    expect(row?.expires_at).toBe((row?.created_at ?? 0) + 60 * 60_000);
    expect(await scheduledAlarm(stub)).toBe(row?.expires_at);

    await expireRows(stub, "reports");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await rows<ReportRow>(stub, "reports")).toEqual([]);
    // Re-armed for the next deadline (the sessions), never for the purged report.
    expect(await scheduledAlarm(stub)).toBe(Math.min(a.session.expiresAt, b.session.expiresAt));
  });

  it("deletes a block once it is due (expires_at is the blocking session's expiry)", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.block(matchId);
    expect(await a.next()).toEqual(ended(matchId, "blocked"));
    expect(await a.next()).toEqual(blocked(matchId));
    const [row] = await rows<BlockRow>(stub, "blocks");
    expect(row?.expires_at).toBe(a.session.expiresAt);

    await expireRows(stub, "blocks");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await rows<BlockRow>(stub, "blocks")).toEqual([]);
    expect(await scheduledAlarm(stub)).toBe(Math.min(a.session.expiresAt, b.session.expiresAt));
  });
});
