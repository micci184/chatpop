import {
  createExecutionContext,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import { buildConnectRequest } from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { resetEmergencyStopLogForTests } from "../../../src/server/security/emergency-stop";
import { createSessionToken } from "../../../src/server/session";
import { CloseCode, decodeServerEvent, websocketUrl } from "../../../src/shared/protocol";
import { TURNSTILE_TEST_SECRET_KEYS } from "../../../src/shared/turnstile";
import type { ServerEvent } from "../../../src/shared/types";

// Validation of load, privacy and operational safeguards (I-24), inside workerd:
//
// 1. Capacity: the Coordinator filled to `LIMITS.maxConnections` with live pairs keeps every pair apart
//    across an emulated hibernation wake-up, refuses one more connection, admits a new one once a slot
//    frees, and the emergency stop ends every connection at full capacity.
// 2. Privacy and log audit: one full session lifecycle through the real Worker (session issue, upgrade,
//    matching, relay, typing, rejected input, report, block, retention purge, misconfiguration) with a
//    distinctive marker in every private input. No marker may reach DO storage, a socket attachment or a
//    log line, and every log line is exactly `{ event, category }`.
//
// Absence checks follow a known round trip (a ping answered by the DO), never a sleep (docs/testing.md).

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":12,"type":"queue.join"}';
/** Not byte-identical to the auto-responded heartbeat, so the DO itself answers it, in frame order. */
const DO_PING = '{"type":"ping","v":12}';

type Stub = DurableObjectStub<MatchingCoordinator>;

class TestClient {
  readonly frames: string[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private waiters: (() => void)[] = [];

  constructor(readonly ws: WebSocket) {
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
    const deadline = Date.now() + 5_000;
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
    this.send(JSON.stringify({ v: 12, type: "chat.send", matchId, clientMsgId, text }));
  }

  /** Every event received before the answer to a DO-handled ping. */
  async untilPong(): Promise<ServerEvent[]> {
    this.send(DO_PING);
    const before: ServerEvent[] = [];
    for (;;) {
      const event = await this.next();
      if (event.type === "pong") return before;
      before.push(event);
    }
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
  return env.MATCHING_COORDINATOR.getByName(`validation-test-${Date.now()}-${++instances}`);
}

async function connect(stub: Stub): Promise<TestClient> {
  const { session } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
  const res = await stub.fetch(buildConnectRequest(session));
  expect(res.status).toBe(101);
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  const client = new TestClient(res.webSocket);
  clients.push(client);
  expect((await client.next()).type).toBe("session.ready");
  return client;
}

/** Every client joins in the same tick; returns each client's matchId once all are paired. */
async function joinAll(all: TestClient[]): Promise<string[]> {
  for (const client of all) client.send(JOIN);
  return Promise.all(
    all.map(async (client) => {
      expect((await client.next()).type).toBe("queue.waiting");
      const found = await client.next();
      expect(found.type).toBe("match.found");
      return (found as { matchId: string }).matchId;
    }),
  );
}

/** Groups clients by matchId; fails unless every match has exactly two members. */
function pairsOf(all: TestClient[], matchIds: string[]): [TestClient, TestClient, string][] {
  const members = new Map<string, TestClient[]>();
  matchIds.forEach((matchId, i) => {
    members.set(matchId, [...(members.get(matchId) ?? []), all[i] as TestClient]);
  });
  return [...members.entries()].map(([matchId, pair]) => {
    expect(pair).toHaveLength(2);
    return [pair[0] as TestClient, pair[1] as TestClient, matchId];
  });
}

describe("capacity at LIMITS.maxConnections (I-24)", () => {
  // 100 sockets through the real handshake: well past the default 5 s on a loaded CI runner.
  it("keeps every pair apart across a wake-up, refuses one more, admits again once a slot frees", {
    timeout: 30_000,
  }, async () => {
    const stub = freshCoordinator();
    const all = await Promise.all(
      Array.from({ length: LIMITS.maxConnections }, () => connect(stub)),
    );
    const pairs = pairsOf(all, await joinAll(all));
    expect(pairs).toHaveLength(LIMITS.maxConnections / 2);

    // Emulated hibernation: the in-memory queue and pair index are rebuilt from the attachments alone,
    // as after a real wake-up (see matching.test.ts).
    const restored = await runInDurableObject<MatchingCoordinator, number>(
      stub,
      (instance) => instance.restoreConnections().length,
    );
    expect(restored).toBe(LIMITS.maxConnections);

    // Every pair still relays to exactly its partner.
    const text = (matchId: string, side: string) => `capacity-${side}-${matchId}`;
    for (const [a, b, matchId] of pairs) {
      a.chat(matchId, "from-a", text(matchId, "a"));
      b.chat(matchId, "from-b", text(matchId, "b"));
    }
    for (const [a, b, matchId] of pairs) {
      for (const [self, side, other] of [
        [a, "a", "b"],
        [b, "b", "a"],
      ] as const) {
        const events = await self.untilPong();
        expect(events).toContainEqual(
          expect.objectContaining({ type: "chat.ack", clientMsgId: `from-${side}` }),
        );
        expect(events).toContainEqual(
          expect.objectContaining({ type: "chat.message", text: text(matchId, other) }),
        );
        expect(events).toHaveLength(2);
      }
    }

    // One more is refused with server_busy / 4429.
    const { session } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
    const res = await stub.fetch(buildConnectRequest(session));
    const busy = new TestClient(res.webSocket as WebSocket);
    expect(await busy.next()).toEqual({
      v: 12,
      type: "error",
      code: "server_busy",
      fatal: true,
      retryAfterMs: LIMITS.serverBusyRetryAfterMs,
    });
    expect(await busy.closed).toEqual({ code: CloseCode.serverBusy, reason: "server_busy" });

    // One client leaving frees its slot: the partner is told, and a new client gets in.
    const [leaver, partner, matchId] = pairs[0] as [TestClient, TestClient, string];
    await leaver.close();
    expect(await partner.next()).toMatchObject({ type: "chat.ended", matchId });
    await connect(stub);
  });

  it("ends every connection with service_unavailable / 4503 at full capacity (emergency stop)", {
    timeout: 30_000,
  }, async () => {
    const stub = freshCoordinator();
    const all = await Promise.all(
      Array.from({ length: LIMITS.maxConnections }, () => connect(stub)),
    );
    await joinAll(all);

    await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
      instance.emergencyStop = true;
    });
    // The next event the object handles ends everything (protocol §9).
    all[0]?.send(DO_PING);
    for (const client of all) {
      expect(await client.next()).toEqual({
        v: 12,
        type: "error",
        code: "service_unavailable",
        fatal: true,
      });
      expect(await client.closed).toEqual({
        code: CloseCode.serviceUnavailable,
        reason: "service_unavailable",
      });
      expect(client.frames).toEqual([]);
    }
    const open = await runInDurableObject(
      stub,
      (_instance, state) =>
        state.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN).length,
    );
    expect(open).toBe(0);
  });
});

// --- Privacy and log audit -------------------------------------------------------------------------

const LOCAL = "http://localhost:5173";
const CLIENT_WS_URL = new URL(websocketUrl(new URL(LOCAL)));
const WS_URL = `${LOCAL}${CLIENT_WS_URL.pathname}${CLIENT_WS_URL.search}`;

/** A distinctive value for every private input; none may be found at rest or in a log line. */
const MARKERS = {
  body: "audit-private-body-5d2e",
  clientMsgId: "audit-client-msg-id-91ab",
  turnstileToken: "audit-turnstile-token-c47f",
  ip: "203.0.113.77",
  forwardedIp: "198.51.100.23",
  userAgent: "audit-user-agent-3e8a",
  emergencyStopValue: "audit-emergency-value-0b6d",
} as const;

/** Exactly what a log line may be: a single JSON string `{ event, category }` of identifier-like values. */
function expectAllowedLogLine(args: unknown[]): void {
  expect(args).toHaveLength(1);
  expect(typeof args[0]).toBe("string");
  const parsed: unknown = JSON.parse(args[0] as string);
  expect(Object.keys(parsed as object).sort()).toEqual(["category", "event"]);
  for (const value of Object.values(parsed as object)) {
    expect(value).toMatch(/^[a-z0-9_]+$/);
  }
}

describe("privacy and log audit over a full session lifecycle (I-24)", () => {
  let siteverifyBodies: string[];

  beforeEach(() => {
    siteverifyBodies = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url !== "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
        throw new Error(`unexpected fetch ${url}`);
      }
      const body = String(init?.body ?? "");
      siteverifyBodies.push(body);
      // A token ending in "-unavailable" meets a Siteverify outage (logged for the operator).
      if (new URLSearchParams(body).get("response")?.endsWith("-unavailable")) {
        return new Response("", { status: 503 });
      }
      return new Response(
        JSON.stringify({ success: true, hostname: "example.com", "error-codes": [] }),
      );
    });
  });

  it("keeps every private input out of storage, attachments and logs", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const stub = freshCoordinator();
    const bindings = (extra: Record<string, string> = {}): AppBindings =>
      ({
        ...env,
        SESSION_SECRET: TEST_SECRET,
        TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEYS.pass,
        // Every upgrade of this test reaches its own Coordinator, not the shared "global" one.
        MATCHING_COORDINATOR: { getByName: () => stub },
        ...extra,
      }) as unknown as AppBindings;
    const clientHeaders = {
      Origin: LOCAL,
      "CF-Connecting-IP": MARKERS.ip,
      "X-Forwarded-For": `${MARKERS.forwardedIp}, ${MARKERS.ip}`,
      "X-Real-IP": MARKERS.ip,
      "User-Agent": MARKERS.userAgent,
    };
    const call = async (request: Request, b = bindings()): Promise<Response> => {
      const ctx = createExecutionContext();
      const res = await worker.fetch(
        request as Request<unknown, IncomingRequestCfProperties>,
        b,
        ctx,
      );
      await waitOnExecutionContext(ctx);
      return res;
    };

    // Session issue through the Worker (Turnstile + cookie), then upgrade through the Worker.
    const cookies: string[] = [];
    const users: TestClient[] = [];
    for (const n of [1, 2]) {
      const issued = await call(
        new Request(`${LOCAL}/api/session`, {
          method: "POST",
          headers: { ...clientHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ turnstileToken: `${MARKERS.turnstileToken}-${n}` }),
        }),
      );
      expect(issued.status).toBe(201);
      const cookie = (issued.headers.get("Set-Cookie") ?? "").split(";")[0] ?? "";
      cookies.push(cookie);
      const upgraded = await call(
        new Request(WS_URL, {
          headers: { ...clientHeaders, Upgrade: "websocket", Cookie: cookie },
        }),
      );
      expect(upgraded.status).toBe(101);
      const user = new TestClient(upgraded.webSocket as WebSocket);
      clients.push(user);
      expect((await user.next()).type).toBe("session.ready");
      users.push(user);
    }
    const [a, b] = users as [TestClient, TestClient];
    const [matchId] = await joinAll([a, b]);
    if (!matchId) throw new Error("no match");

    // Relay, typing and every kind of rejected input, each carrying the body marker.
    a.chat(matchId, MARKERS.clientMsgId, MARKERS.body);
    expect(await b.next()).toMatchObject({ type: "chat.message", text: MARKERS.body });
    expect(await a.next()).toMatchObject({ type: "chat.ack", clientMsgId: MARKERS.clientMsgId });
    b.send(JSON.stringify({ v: 12, type: "chat.typing", matchId, typing: true }));
    a.send(`{"v":12,"type":"chat.send","text":"${MARKERS.body}","x":`); // malformed
    a.chat(matchId, `${MARKERS.clientMsgId}-2`, `${MARKERS.body}‮`); // rejected character
    a.chat(
      matchId,
      `${MARKERS.clientMsgId}-3`,
      `${"x".repeat(LIMITS.messageMaxCodePoints)}${MARKERS.body}`,
    ); // too long
    a.chat("6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69", `${MARKERS.clientMsgId}-4`, MARKERS.body); // stale
    expect((await a.untilPong()).filter((event) => event.type === "error")).toHaveLength(4);

    // Report, then block (ends the chat for both).
    a.send(JSON.stringify({ v: 12, type: "chat.report", matchId, reason: "harassment" }));
    expect(await a.next()).toMatchObject({ type: "chat.reported", matchId });
    a.send(JSON.stringify({ v: 12, type: "chat.block", matchId }));
    await a.untilPong();
    await b.untilPong();

    // A misconfigured emergency stop logs its category, never the value. The line is logged once per
    // isolate, so forget an earlier one: the audit below then sees it for certain.
    resetEmergencyStopLogForTests();
    const stopped = await call(
      new Request(`${LOCAL}/api/session`, {
        headers: { ...clientHeaders, Cookie: cookies[0] ?? "" },
      }),
      bindings({ EMERGENCY_STOP: MARKERS.emergencyStopValue }),
    );
    expect(stopped.status).toBe(503);

    // A Siteverify outage is logged for the operator, with neither the token nor the client.
    const outage = await call(
      new Request(`${LOCAL}/api/session`, {
        method: "POST",
        headers: { ...clientHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ turnstileToken: `${MARKERS.turnstileToken}-unavailable` }),
      }),
    );
    expect(outage.status).toBe(503);

    // Siteverify is the only outbound call: it gets the token (its purpose), never the client's IP.
    expect(siteverifyBodies.length).toBeGreaterThanOrEqual(3);
    for (const body of siteverifyBodies) {
      expect(new URLSearchParams(body).has("remoteip")).toBe(false);
      expect(body).not.toContain(MARKERS.ip);
      expect(body).not.toContain(MARKERS.forwardedIp);
    }

    const tokens = cookies.map((cookie) => cookie.slice(cookie.indexOf("=") + 1));
    const forbiddenAtRest = [
      MARKERS.body,
      MARKERS.clientMsgId,
      MARKERS.turnstileToken,
      MARKERS.ip,
      MARKERS.forwardedIp,
      MARKERS.userAgent,
      MARKERS.emergencyStopValue,
      ...tokens,
    ];

    const dump = await runInDurableObject(stub, async (_instance, state) => {
      const tables = state.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .map((row) => row.name)
        .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_"));
      const rows = Object.fromEntries(
        tables.map((table) => [
          table,
          state.storage.sql.exec(`SELECT * FROM "${table}"`).toArray(),
        ]),
      );
      return {
        tables,
        rows,
        kv: [...(await state.storage.list()).entries()],
        attachments: state.getWebSockets().map((ws) => ws.deserializeAttachment()),
      };
    });
    // Only counters/timestamps per session, blocks and reports (pseudonymous ids, a reason code).
    expect([...dump.tables].sort()).toEqual(["blocks", "reports", "session_limits"]);
    expect(dump.kv).toEqual([]);
    expect(dump.rows.reports).toHaveLength(1);
    expect(Object.keys(dump.rows.reports?.[0] ?? {}).sort()).toEqual([
      "created_at",
      "expires_at",
      "id",
      "match_id",
      "reason",
      "reported_session_id",
      "reporter_session_id",
    ]);
    const atRest = JSON.stringify(dump);
    for (const marker of forbiddenAtRest) expect(atRest).not.toContain(marker);

    // Retention: once due, the alarm purges reports and blocks entirely.
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec("UPDATE reports SET expires_at = 0");
      state.storage.sql.exec("UPDATE blocks SET expires_at = 0");
    });
    await runDurableObjectAlarm(stub);
    const left = await runInDurableObject(stub, (_instance, state) => ({
      reports: state.storage.sql.exec("SELECT COUNT(*) AS n FROM reports").one().n,
      blocks: state.storage.sql.exec("SELECT COUNT(*) AS n FROM blocks").one().n,
    }));
    expect(left).toEqual({ reports: 0, blocks: 0 });

    // Logs: only `{ event, category }`, and none of the private inputs nor any identifier.
    const calls = logs.flatMap((spy) => spy.mock.calls);
    expect(calls).toContainEqual([
      JSON.stringify({ event: "turnstile_siteverify", category: "unavailable" }),
    ]);
    expect(calls).toContainEqual([
      JSON.stringify({ event: "emergency_stop_misconfigured", category: "unknown_value" }),
    ]);
    for (const args of calls) expectAllowedLogLine(args);
    const logged = JSON.stringify(calls);
    const sessionIds = dump.attachments.map(
      (attachment) => (attachment as { sessionId: string }).sessionId,
    );
    expect(sessionIds).toHaveLength(2);
    for (const marker of [...forbiddenAtRest, ...sessionIds, matchId]) {
      expect(logged).not.toContain(marker);
    }
  });
});
