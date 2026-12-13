import {
  createExecutionContext,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  readAttachment,
  writeAttachment,
} from "../../../src/server/durable-objects/connection";
import {
  type MatchingCoordinator,
  ONLINE_REUSE_MS,
} from "../../../src/server/durable-objects/matching-coordinator";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { ONLINE_CACHE_CONTROL } from "../../../src/server/routes/online";
import { API_SECURITY_HEADERS } from "../../../src/server/security/headers";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import { OnlineResponseSchema } from "../../../src/shared/schemas";
import type { ServerEvent } from "../../../src/shared/types";

// Online count (PRESENCE-01): what the Coordinator counts (connect, replacement, close, expiry,
// hibernation) and how `GET /api/online` serves it (cache, emergency stop, origin, no parameters).

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":10,"type":"queue.join"}';
const SECRET_TEXT = "online-body-must-never-be-stored";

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
    this.send(JSON.stringify({ v: 10, type: "chat.send", matchId, clientMsgId, text }));
  }

  leave(matchId: string): void {
    this.send(JSON.stringify({ v: 10, type: "chat.leave", matchId }));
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
/** A fresh Coordinator that counts on every call (no reuse window), unless a test sets one. */
async function freshCoordinator(reuseMs = 0): Promise<Stub> {
  const stub = env.MATCHING_COORDINATOR.getByName(`online-test-${Date.now()}-${++instances}`);
  await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
    instance.onlineReuseMs = reuseMs;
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

async function online(stub: Stub): Promise<number> {
  const counted = await stub.online();
  // Only the total and when it was counted: no list, id or breakdown.
  expect(Object.keys(counted).sort()).toEqual(["at", "online"]);
  return counted.online;
}

/** Give the DO a moment to run a close event. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

describe("Coordinator online count", () => {
  it("counts every connected session whatever its state: idle, waiting, chatting, ended", async () => {
    const stub = await freshCoordinator();
    expect(await online(stub)).toBe(0);
    const a = await connect(stub);
    expect(await online(stub)).toBe(1);
    const b = await connect(stub);
    const c = await connect(stub);
    expect(await online(stub)).toBe(3);

    // a and b chat, c waits.
    a.send(JOIN);
    await a.next();
    b.send(JOIN);
    await b.next();
    const found = await b.next();
    await a.next();
    c.send(JOIN);
    await c.next();
    expect(await online(stub)).toBe(3);

    // A chat that ended leaves both sides connected (end screen): still counted.
    a.send(
      JSON.stringify({
        v: 10,
        type: "chat.leave",
        matchId: (found as { matchId: string }).matchId,
      }),
    );
    await a.next();
    await b.next();
    expect(await online(stub)).toBe(3);
  });

  it("drops a session when its socket closes, and counts a replaced session once", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    expect(await online(stub)).toBe(2);

    // Same session from another tab: the old socket is replaced, not added.
    await connect(stub, a.session);
    expect(await online(stub)).toBe(2);

    await b.close();
    await settle();
    expect(await online(stub)).toBe(1);
  });

  it("drops a session whose expiry the alarm handles", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub);
    await connect(stub);
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets(a.session.sessionId)) {
        const current = readAttachment(ws);
        if (current) writeAttachment(ws, { ...current, sessionExpiresAt: Date.now() - 1 });
      }
    });
    await runDurableObjectAlarm(stub);
    expect((await a.closed).code).toBe(CloseCode.sessionInvalid);
    expect(await online(stub)).toBe(1);
  });

  it("counts the same after a hibernation wake-up rebuilds memory from the sockets", async () => {
    const stub = await freshCoordinator();
    await connect(stub);
    const b = await connect(stub);
    b.send(JOIN);
    await b.next();
    expect(await online(stub)).toBe(2);
    await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
      instance.restoreConnections();
    });
    expect(await online(stub)).toBe(2);
  });

  it("never counts a socket that is no longer open, even before its close event runs", async () => {
    const stub = await freshCoordinator();
    await connect(stub);
    const b = await connect(stub);
    await runInDurableObject(stub, (_instance, state) => {
      // Closed from the server side: readyState leaves OPEN at once, the close event comes later.
      for (const ws of state.getWebSockets(b.session.sessionId)) ws.close(CloseCode.normal, "test");
    });
    expect(await online(stub)).toBe(1);
  });

  it("reuses a counted total for the reuse window, then counts again", async () => {
    expect(ONLINE_REUSE_MS).toBe(10_000);
    const stub = await freshCoordinator(60_000);
    const first = await stub.online();
    await connect(stub);
    // Within the window: the same answer, same time.
    expect(await stub.online()).toEqual(first);
    await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
      instance.onlineReuseMs = 0;
    });
    const next = await stub.online();
    expect(next.online).toBe(1);
    expect(next.at).toBeGreaterThanOrEqual(first.at);
  });
});

// The route, with a stand-in Coordinator so the number of Coordinator calls can be counted.
describe("GET /api/online", () => {
  const BASE = "https://chatpop.test";
  let calls: number;

  function bindings(overrides: Partial<Record<string, string>> = {}): AppBindings {
    const coordinator = {
      online: async () => {
        calls += 1;
        return { online: 7, at: 1_700_000_000_000 };
      },
    };
    return {
      ...env,
      ...overrides,
      MATCHING_COORDINATOR: { getByName: () => coordinator },
    } as unknown as AppBindings;
  }

  async function call(request: Request, b = bindings()): Promise<Response> {
    const ctx = createExecutionContext();
    const res = await worker.fetch(
      request as Request<unknown, IncomingRequestCfProperties>,
      b,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    return res;
  }

  beforeEach(async () => {
    calls = 0;
    await caches.default.delete(new Request(`${BASE}/api/online`));
  });

  it("answers { online, at } with the API headers and a 30 s public cache", async () => {
    const res = await call(new Request(`${BASE}/api/online`));
    expect(res.status).toBe(200);
    const body = OnlineResponseSchema.parse(await res.json());
    expect(body).toEqual({ online: 7, at: 1_700_000_000_000 });
    for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
      if (name !== "Cache-Control") expect(res.headers.get(name)).toBe(value);
    }
    expect(res.headers.get("Cache-Control")).toBe(ONLINE_CACHE_CONTROL);
    expect(ONLINE_CACHE_CONTROL).toBe("public, max-age=30");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("asks the Coordinator once per cache window, however many visitors ask", async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await call(new Request(`${BASE}/api/online`));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ online: 7, at: 1_700_000_000_000 });
    }
    expect(calls).toBe(1);
  });

  it.each(["on", "maybe"])(
    "answers 503 service_unavailable (no-store) during an emergency stop (%s), before the cache",
    async (value) => {
      await call(new Request(`${BASE}/api/online`));
      const res = await call(
        new Request(`${BASE}/api/online`),
        bindings({ EMERGENCY_STOP: value }),
      );
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "service_unavailable" });
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(calls).toBe(1);
    },
  );

  it("refuses a cross-origin request and accepts its own origin", async () => {
    const cross = await call(
      new Request(`${BASE}/api/online`, { headers: { Origin: "https://evil.example" } }),
    );
    expect(cross.status).toBe(403);
    expect(await cross.json()).toEqual({ error: "forbidden_origin" });
    expect(cross.headers.get("Cache-Control")).toBe("no-store");
    const own = await call(new Request(`${BASE}/api/online`, { headers: { Origin: BASE } }));
    expect(own.status).toBe(200);
    expect(calls).toBe(1);
  });

  it.each(["?fresh=1", "?v=10", "?a=1&b=2"])(
    "refuses any query (%s) instead of bypassing the cache",
    async (query) => {
      const res = await call(new Request(`${BASE}/api/online${query}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request" });
      expect(calls).toBe(0);
    },
  );

  it("is GET only", async () => {
    const res = await call(new Request(`${BASE}/api/online`, { method: "POST", body: "{}" }));
    expect(res.status).toBe(404);
    expect(calls).toBe(0);
  });
});
