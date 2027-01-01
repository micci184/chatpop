import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  readAttachment,
  writeAttachment,
} from "../../../src/server/durable-objects/connection";
import { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { RateLimitConfig } from "../../../src/server/security/rate-limit";
import { CloseCode, PONG_FRAME, PROTOCOL_VERSION } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";
import {
  attachment,
  CANCEL,
  closeClients,
  connect,
  DO_PING,
  expectSilent,
  freshCoordinator,
  JOIN,
  newSession,
  pair,
  type Stub,
  upgrade,
} from "./harness";

// Per-session rate limits, resource caps and the emergency stop in the Coordinator (I-20), over real
// sockets on a fresh instance per test. Limits are shortened per instance (`rateLimits` seam) so no test
// waits for a real window; the pure logic is unit-tested in tests/unit/rate-limit.test.ts.

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
});

function setLimits(stub: Stub, limits: Partial<RateLimitConfig>): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.rateLimits = { ...instance.rateLimits, ...limits };
  });
}

/** Emulate a hibernation wake-up: memory is rebuilt from the attachments. */
function hibernate(stub: Stub): Promise<void> {
  return runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.restoreConnections();
  });
}

function expectRateLimited(event: ServerEvent, rejected?: string, maxRetryAfterMs = 60_000) {
  expect(event).toMatchObject({ type: "error", code: "rate_limited", fatal: false });
  if (rejected) expect(event).toMatchObject({ rejected });
  const { retryAfterMs } = event as { retryAfterMs: number };
  expect(retryAfterMs).toBeGreaterThan(0);
  expect(retryAfterMs).toBeLessThanOrEqual(maxRetryAfterMs);
}

describe("message rate (LIMITS.messageRate)", () => {
  it("relays up to the limit and answers the next send with rate_limited + clientMsgId", async () => {
    const stub = freshCoordinator();
    await setLimits(stub, { messageRate: { count: 3, windowMs: 60_000 } });
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    for (const id of ["rl-ok-1", "rl-ok-2", "rl-ok-3"]) {
      a.chat(matchId, id);
      expect((await b.next()).type).toBe("chat.message");
      expect(await a.next()).toMatchObject({ type: "chat.ack", clientMsgId: id });
    }
    a.chat(matchId, "rl-over-limit-4");
    const rejected = await a.next();
    expectRateLimited(rejected, "chat.send");
    expect(rejected).toMatchObject({ clientMsgId: "rl-over-limit-4" });
    await expectSilent(b);
    // The partner's own budget is separate.
    b.chat(matchId, "rl-partner-ok");
    expect((await a.next()).type).toBe("chat.message");
  });

  it("keeps the count across a hibernation wake-up and a reconnect of the same session", async () => {
    const stub = freshCoordinator();
    await setLimits(stub, { messageRate: { count: 2, windowMs: 60_000 }, requeueCooldownMs: 0 });
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    a.chat(matchId, "rl-h-1");
    await a.next();
    await hibernate(stub);
    a.chat(matchId, "rl-h-2");
    expect((await a.next()).type).toBe("chat.ack");
    await hibernate(stub);
    a.chat(matchId, "rl-h-3");
    expectRateLimited(await a.next(), "chat.send");

    // A reload (new connection of the same session) does not reset the window.
    await a.close();
    const a2 = await connect(stub, a.session);
    expect((await attachment(stub, a2))?.limits.sends).toHaveLength(2);
    const c = await connect(stub);
    const next = await pair(a2, c);
    a2.chat(next, "rl-h-4");
    expectRateLimited(await a2.next(), "chat.send");
    await expectSilent(c);
  });
});

describe("requeue cooldown (LIMITS.requeueCooldownMs)", () => {
  it("refuses queue.join right after a cancel, with the time left", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    a.send(CANCEL);
    expect(await a.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "queue.left",
      reason: "cancelled",
    });
    a.send(JOIN);
    expectRateLimited(await a.next(), "queue.join", LIMITS.requeueCooldownMs);
    expect((await attachment(stub, a))?.state).toBe("IDLE");
  });

  it("starts for both sides when a chat ends, and for the partner of a lost connection", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.leave", matchId }));
    expect((await a.next()).type).toBe("chat.ended");
    expect((await b.next()).type).toBe("chat.ended");
    for (const side of [a, b]) {
      side.send(JOIN);
      expectRateLimited(await side.next(), "queue.join", LIMITS.requeueCooldownMs);
    }

    const [c, d] = [await connect(stub), await connect(stub)];
    await pair(c, d);
    await c.close();
    expect(await d.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    d.send(JOIN);
    expectRateLimited(await d.next(), "queue.join", LIMITS.requeueCooldownMs);
  });

  it("survives a reload: the new connection of a session that left the queue still waits", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    // Closing while waiting leaves the queue.
    await a.close();
    const a2 = await connect(stub, a.session);
    a2.send(JOIN);
    expectRateLimited(await a2.next(), "queue.join", LIMITS.requeueCooldownMs);

    // Replacing a waiting connection (second tab) leaves the queue too.
    await setLimits(stub, { requeueCooldownMs: 0 });
    a2.send(JOIN);
    expect((await a2.next()).type).toBe("queue.waiting");
    await setLimits(stub, { requeueCooldownMs: LIMITS.requeueCooldownMs });
    const a3 = await connect(stub, a.session);
    expect(await a2.next()).toMatchObject({ code: "session_replaced" });
    a3.send(JOIN);
    expectRateLimited(await a3.next(), "queue.join", LIMITS.requeueCooldownMs);
  });

  it("starts for the survivor when a hibernation wake-up ends a chat whose partner is gone", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const restored = await runInDurableObject(stub, (_instance, state) => {
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      // b's record cannot be trusted any more; a wake-up (fresh instance, empty memory) ends the pair.
      wsB.serializeAttachment({ broken: true });
      new MatchingCoordinator(state, env);
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      return readAttachment(wsA);
    });
    expect(restored).toMatchObject({ state: "ENDED", lastMatchId: matchId });
    expect(restored?.limits.lastQueueExitAt).not.toBeNull();
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    // (The test's original instance keeps its own stale memory, so the next join is not checked here:
    // the cooldown is in a's attachment, which is what a woken object reads.)
  });

  it("carries the limits of a replaced socket that is already closing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    const carried = await runInDurableObject<MatchingCoordinator, unknown>(
      stub,
      async (instance, state) => {
        const [old] = state.getWebSockets(a.session.sessionId) as [WebSocket];
        // Closing, but its close event has not been processed yet.
        old.close(CloseCode.normal, "closing");
        expect(old.readyState).not.toBe(WebSocket.OPEN);
        await instance.fetch(buildConnectRequest(a.session));
        const fresh = state
          .getWebSockets(a.session.sessionId)
          .map((ws) => readAttachment(ws))
          .filter((x) => x !== null);
        return fresh[0]?.limits;
      },
    );
    expect(carried).toMatchObject({ connects: { count: 2 } });
    expect((carried as { lastQueueExitAt: number | null }).lastQueueExitAt).not.toBeNull();
  });

  it("lets the session join once the cooldown is over", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(JOIN);
    await a.next();
    a.send(CANCEL);
    await a.next();
    a.send(JOIN);
    expectRateLimited(await a.next(), "queue.join", LIMITS.requeueCooldownMs);
    // Let the cooldown pass without waiting for it: move the queue exit back by the whole cooldown in the
    // attachment, which every frame reads its limit state from.
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets(a.session.sessionId)) {
        const current = readAttachment(ws);
        const exitAt = current?.limits.lastQueueExitAt;
        if (!current || exitAt == null) throw new Error("no queue exit recorded");
        writeAttachment(ws, {
          ...current,
          limits: { ...current.limits, lastQueueExitAt: exitAt - LIMITS.requeueCooldownMs },
        });
      }
    });
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
  });
});

describe("frame budget (LIMITS.frameRate)", () => {
  it("drops frames over the budget undecoded and answers only the first of them", async () => {
    const stub = freshCoordinator();
    await setLimits(stub, { frameRate: { count: 3, windowMs: 60_000 } });
    const a = await connect(stub);
    for (let i = 0; i < 6; i++) a.send(DO_PING);
    for (let i = 0; i < 3; i++) expect(await a.nextRaw()).toBe(PONG_FRAME);
    const limited = await a.next();
    expectRateLimited(limited);
    expect(limited).not.toHaveProperty("rejected");
    // Over-budget frames are violations: once all three are counted, every frame has been handled.
    await vi.waitFor(async () => {
      expect((await attachment(stub, a))?.limits.violations?.count).toBe(3);
    });
    // A round trip needs a frame within the budget: raise it, so the ping is answered (not a violation).
    await setLimits(stub, { frameRate: { count: 100, windowMs: 60_000 } });
    await expectSilent(a);
    expect((await attachment(stub, a))?.limits.violations?.count).toBe(3);
  });
});

describe("error replies (LIMITS.errorReplyRate)", () => {
  it("caps the replies to a flood of stale typing and stale sends", async () => {
    const stub = freshCoordinator();
    await setLimits(stub, { errorReplyRate: { count: 2, windowMs: 60_000 } });
    const [a, b] = [await connect(stub), await connect(stub)];
    await pair(a, b);
    const stale = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";
    for (let i = 0; i < 3; i++) {
      a.send(
        JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: stale, typing: true }),
      );
      a.chat(stale, `rl-stale-${i}`);
    }
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.typing" });
    expect(await a.next()).toMatchObject({ code: "stale_match", rejected: "chat.send" });
    await expectSilent(a, b);
  });
});

describe("policy violations (LIMITS.violationRate)", () => {
  it("closes with policy_violation / 4008 at the limit, and the count survives a reconnect", async () => {
    const stub = freshCoordinator();
    await setLimits(stub, { violationRate: { count: 3, windowMs: 60_000 } });
    const a = await connect(stub);
    a.send("not json");
    expect(await a.next()).toMatchObject({ code: "invalid_frame" });
    a.send(`{"v":${PROTOCOL_VERSION},"type":"no.such.event"}`);
    expect(await a.next()).toMatchObject({ code: "unknown_event" });
    a.send(CANCEL); // invalid_state in IDLE
    expect(await a.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "policy_violation",
      fatal: true,
    });
    expect(await a.closed).toEqual({
      code: CloseCode.policyViolation,
      reason: "policy_violation",
    });

    // Reconnecting does not reset the count: the next violation ends the new connection at once.
    const a2 = await connect(stub, a.session);
    a2.send("still not json");
    expect(await a2.next()).toMatchObject({ code: "policy_violation", fatal: true });
    expect((await a2.closed).code).toBe(CloseCode.policyViolation);
  });

  it("does not count well-formed traffic as violations", async () => {
    const stub = freshCoordinator();
    await setLimits(stub, { violationRate: { count: 1, windowMs: 60_000 } });
    const [a, b] = [await connect(stub), await connect(stub)];
    const matchId = await pair(a, b);
    a.chat(matchId, "rl-fine");
    expect((await b.next()).type).toBe("chat.message");
    expect((await a.next()).type).toBe("chat.ack");
    expect((await attachment(stub, a))?.limits.violations).toBeNull();
  });
});

describe("connections per session (LIMITS.connectRate)", () => {
  it("refuses a connection over the limit with server_busy / 4429 and keeps the live one", async () => {
    const stub = freshCoordinator();
    await setLimits(stub, { connectRate: { count: 2, windowMs: 60_000 } });
    const session = await newSession();
    await connect(stub, session);
    const second = await connect(stub, session);
    const refused = await upgrade(stub, session);
    const error = await refused.next();
    expect(error).toMatchObject({ type: "error", code: "server_busy", fatal: true });
    expect((error as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(0);
    expect((await refused.closed).code).toBe(CloseCode.serverBusy);

    // The live connection was not replaced and still works.
    second.send(DO_PING);
    expect(await second.nextRaw()).toBe(PONG_FRAME);
    expect(second.frames).toEqual([]);
  });
});

describe("saved limit state", () => {
  it("saves nothing but counters keyed by the internal session id, and hands it back on reconnect", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(JOIN);
    await a.next();
    await a.close();
    // Saved by the close handler, which may still be on its way when the client sees the close.
    const rows = await vi.waitFor(async () => {
      const saved = await runInDurableObject(stub, (_instance, state) =>
        state.storage.sql
          .exec<{ session_id: string; purge_at: number; state: string }>(
            "SELECT * FROM session_limits",
          )
          .toArray(),
      );
      expect(saved).toHaveLength(1);
      return saved;
    });
    const [row] = rows as [{ session_id: string; purge_at: number; state: string }];
    expect(row.session_id).toBe(a.session.sessionId);
    expect(row.purge_at).toBeLessThanOrEqual(a.session.expiresAt);
    expect(Object.keys(JSON.parse(row.state)).sort()).toEqual(
      [
        "connects",
        "errors",
        "frames",
        "lastQueueExitAt",
        "reactions",
        "reports",
        "sends",
        "violations",
      ].sort(),
    );

    // The next connection takes the row back.
    await connect(stub, a.session);
    const after = await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("SELECT * FROM session_limits").toArray(),
    );
    expect(after).toEqual([]);
  });
});

describe("emergency stop", () => {
  it("ends every open connection with service_unavailable / 4503 and refuses new ones", async () => {
    const stub = freshCoordinator();
    const [a, b] = [await connect(stub), await connect(stub)];
    await pair(a, b);
    const waiter = await connect(stub);
    waiter.send(JOIN);
    expect((await waiter.next()).type).toBe("queue.waiting");

    await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
      instance.emergencyStop = true;
    });
    a.send(DO_PING);
    for (const client of [a, b, waiter]) {
      expect(await client.next()).toEqual({
        v: PROTOCOL_VERSION,
        type: "error",
        code: "service_unavailable",
        fatal: true,
      });
      expect(await client.closed).toEqual({
        code: CloseCode.serviceUnavailable,
        reason: "service_unavailable",
      });
      // No chat.ended, pong or queue event before or after.
      expect(client.frames).toEqual([]);
    }

    const late = await upgrade(stub, await newSession());
    expect(await late.next()).toMatchObject({ code: "service_unavailable", fatal: true });
    expect((await late.closed).code).toBe(CloseCode.serviceUnavailable);
  });
});
