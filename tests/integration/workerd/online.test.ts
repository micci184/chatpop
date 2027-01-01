import {
  createExecutionContext,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAttachment, writeAttachment } from "../../../src/server/durable-objects/connection";
import {
  type MatchingCoordinator,
  ONLINE_REUSE_MS,
} from "../../../src/server/durable-objects/matching-coordinator";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { ONLINE_CACHE_CONTROL } from "../../../src/server/routes/online";
import { API_SECURITY_HEADERS } from "../../../src/server/security/headers";
import { CloseCode, PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { OnlineResponseSchema } from "../../../src/shared/schemas";
import {
  closeClients,
  connect,
  freshCoordinator,
  JOIN,
  noRequeueCooldown,
  type Stub,
} from "./harness";

// Online count (PRESENCE-01): what the Coordinator counts (connect, replacement, close, expiry,
// hibernation) and how `GET /api/online` serves it (cache, emergency stop, origin, no parameters).

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
});

/** A fresh Coordinator that counts on every call (no reuse window), unless a test sets one. */
function countingCoordinator(reuseMs = 0): Promise<Stub> {
  return freshCoordinator((instance) => {
    instance.onlineReuseMs = reuseMs;
    noRequeueCooldown(instance);
  });
}

async function online(stub: Stub): Promise<number> {
  const counted = await stub.online();
  // Only the total and when it was counted: no list, id or breakdown.
  expect(Object.keys(counted).sort()).toEqual(["at", "online"]);
  return counted.online;
}

describe("Coordinator online count", () => {
  it("counts every connected session whatever its state: idle, waiting, chatting, ended", async () => {
    const stub = await countingCoordinator();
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
        v: PROTOCOL_VERSION,
        type: "chat.leave",
        matchId: (found as { matchId: string }).matchId,
      }),
    );
    await a.next();
    await b.next();
    expect(await online(stub)).toBe(3);
  });

  it("drops a session when its socket closes, and counts a replaced session once", async () => {
    const stub = await countingCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    expect(await online(stub)).toBe(2);

    // Same session from another tab: the old socket is replaced, not added.
    await connect(stub, a.session);
    expect(await online(stub)).toBe(2);

    await b.close();
    // Counted down by the close handler, which may still be on its way when the client sees the close.
    await vi.waitFor(async () => expect(await online(stub)).toBe(1));
  });

  it("drops a session whose expiry the alarm handles", async () => {
    const stub = await countingCoordinator();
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
    const stub = await countingCoordinator();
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
    const stub = await countingCoordinator();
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
    const stub = await countingCoordinator(60_000);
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

  it.each(["?fresh=1", `?v=${PROTOCOL_VERSION}`, "?a=1&b=2"])(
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
