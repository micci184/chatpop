import {
  createExecutionContext,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  ATTACHMENT_VERSION,
  buildConnectRequest,
  type ConnectionAttachment,
  ConnectionAttachmentSchema,
  newAttachment,
  readAttachment,
} from "../../../src/server/durable-objects/connection";
import { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { COORDINATOR_NAME } from "../../../src/server/routes/websocket";
import { API_SECURITY_HEADERS } from "../../../src/server/security/headers";
import { createSessionToken, SESSION_COOKIE_NAME, type Session } from "../../../src/server/session";
import {
  CloseCode,
  PING_FRAME,
  PONG_FRAME,
  PROTOCOL_VERSION,
  websocketUrl,
} from "../../../src/shared/protocol";
import { HttpErrorBodySchema } from "../../../src/shared/schemas";
import { closeClients, expireSessionNow, register, TEST_SECRET, TestClient } from "./harness";

const BASE = "https://chatpop.example";
// The client's URL (shared helper), so a change to it cannot drift from what the Worker accepts.
const CLIENT_WS_URL = new URL(websocketUrl(new URL(BASE)));
const WS_PATH = `${CLIENT_WS_URL.pathname}${CLIENT_WS_URL.search}`;

/** Headers every `/api` response carries (src/server/security/headers.ts). */
function expectApiSecurityHeaders(res: Response): void {
  for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
    expect(res.headers.get(name)).toBe(value);
  }
}

function testEnv(overrides: Partial<AppBindings> = {}): AppBindings {
  return { ...env, SESSION_SECRET: TEST_SECRET, ...overrides };
}

/** Bindings whose DO must never be reached: any contact turns into a 4500 close the tests would catch. */
function envWithoutCoordinator(): AppBindings {
  const unreachable = {
    getByName() {
      throw new Error("the Coordinator DO must not be contacted");
    },
  } as unknown as AppBindings["MATCHING_COORDINATOR"];
  return testEnv({ MATCHING_COORDINATOR: unreachable });
}

/** A session and the cookie that carries it. */
async function issueSession(now = Date.now()): Promise<{ cookie: string; session: Session }> {
  const { token, session } = await createSessionToken(TEST_SECRET, now, LIMITS.sessionTtlMs);
  return { cookie: `${SESSION_COOKIE_NAME}=${token}`, session };
}

/** The attachment of a fresh connection whose session has `connects` accepted connections (I-20). */
function connected(session: Session, connects: number): ConnectionAttachment {
  const fresh = newAttachment(session);
  return {
    ...fresh,
    limits: { ...fresh.limits, connects: { start: expect.any(Number), count: connects } },
  };
}

function upgradeRequest(
  init: {
    path?: string;
    origin?: string | null;
    cookie?: string;
    upgrade?: boolean;
    subprotocol?: string;
  } = {},
): Request {
  const headers = new Headers();
  const origin = init.origin === undefined ? BASE : init.origin;
  if (origin !== null) headers.set("Origin", origin);
  if (init.upgrade !== false) headers.set("Upgrade", "websocket");
  if (init.cookie) headers.set("Cookie", init.cookie);
  if (init.subprotocol !== undefined) headers.set("Sec-WebSocket-Protocol", init.subprotocol);
  return new Request(`${BASE}${init.path ?? WS_PATH}`, { headers });
}

async function call(request: Request, bindings: AppBindings = testEnv()): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    request as Request<unknown, IncomingRequestCfProperties>,
    bindings,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
});

function clientOf(res: Response): TestClient {
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  if (!ws) throw new Error("no WebSocket on the response");
  return register(new TestClient(ws));
}

/** Open an accepted connection and consume its `session.ready`. */
async function connectViaWorker(cookie: string): Promise<TestClient> {
  const client = clientOf(await call(upgradeRequest({ cookie })));
  const ready = await client.next();
  expect(ready.type).toBe("session.ready");
  return client;
}

async function expectRejected(res: Response, code: string, closeCode: number): Promise<void> {
  const client = clientOf(res);
  expect(await client.next()).toEqual({ v: PROTOCOL_VERSION, type: "error", code, fatal: true });
  expect(await client.closed).toEqual({ code: closeCode, reason: code });
}

function coordinator() {
  return env.MATCHING_COORDINATOR.getByName(COORDINATOR_NAME);
}

describe("GET /api/ws — HTTP rejections", () => {
  it.each([
    ["missing", null],
    ["null", "null"],
    ["cross-site", "https://evil.example"],
    ["different scheme", "http://chatpop.example"],
  ])("refuses a %s Origin with 403 and accepts nothing", async (_label, origin) => {
    const { cookie } = await issueSession();
    const res = await call(upgradeRequest({ origin, cookie }), envWithoutCoordinator());
    expect(res.status).toBe(403);
    expect(res.webSocket).toBeNull();
    expectApiSecurityHeaders(res);
    expect(HttpErrorBodySchema.parse(await res.json())).toEqual({ error: "forbidden_origin" });
  });

  it("answers a request without Upgrade: websocket with 426", async () => {
    const { cookie } = await issueSession();
    const res = await call(upgradeRequest({ cookie, upgrade: false }), envWithoutCoordinator());
    expect(res.status).toBe(426);
    expect(res.headers.get("Upgrade")).toBe("websocket");
    expectApiSecurityHeaders(res);
    expect(await res.json()).toEqual({ error: "upgrade_required" });
  });

  it.each(["chatpop", "v1, chat", ""])(
    "refuses an upgrade offering a subprotocol (%j) with 400 and accepts nothing",
    async (subprotocol) => {
      const { cookie } = await issueSession();
      const res = await call(upgradeRequest({ cookie, subprotocol }), envWithoutCoordinator());
      expect(res.status).toBe(400);
      expect(res.webSocket).toBeNull();
      expectApiSecurityHeaders(res);
      expect(HttpErrorBodySchema.parse(await res.json())).toEqual({ error: "invalid_request" });
    },
  );
});

describe("GET /api/ws — rejections inside the socket (no DO contact)", () => {
  it.each([
    "/api/ws",
    `/api/ws?v=${PROTOCOL_VERSION + 1}`,
    // Previous versions: a stale tab must be told to reload.
    ...Array.from({ length: PROTOCOL_VERSION - 1 }, (_, i) => `/api/ws?v=${i + 1}`),
    "/api/ws?v=01",
    `/api/ws?v=${PROTOCOL_VERSION}&v=5`,
    "/api/ws?v=",
    `/api/ws?v=${PROTOCOL_VERSION}&x=1`,
    "/api/ws?x=1&v=5",
    `/api/ws?v=${PROTOCOL_VERSION}&`,
    "/api/ws?%76=1",
    "/api/ws?v=%31",
    `/api/ws?v=${PROTOCOL_VERSION};`,
  ])("rejects %s with unsupported_version and close 4000", async (path) => {
    const { cookie } = await issueSession();
    const res = await call(upgradeRequest({ path, cookie }), envWithoutCoordinator());
    await expectRejected(res, "unsupported_version", CloseCode.protocolError);
  });

  it.each(["on", "1"])(
    "rejects every upgrade with service_unavailable and close 4503 during an emergency stop (%s)",
    async (value) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { cookie } = await issueSession();
      const stopped = {
        ...envWithoutCoordinator(),
        EMERGENCY_STOP: value,
      } as unknown as AppBindings;
      const res = await call(upgradeRequest({ cookie }), stopped);
      await expectRejected(res, "service_unavailable", CloseCode.serviceUnavailable);
    },
  );

  it("rejects a missing session with session_invalid and close 4401", async () => {
    const res = await call(upgradeRequest(), envWithoutCoordinator());
    await expectRejected(res, "session_invalid", CloseCode.sessionInvalid);
  });

  it("rejects an expired session with session_invalid and close 4401", async () => {
    const { cookie } = await issueSession(Date.now() - LIMITS.sessionTtlMs - 1_000);
    const res = await call(upgradeRequest({ cookie }), envWithoutCoordinator());
    await expectRejected(res, "session_invalid", CloseCode.sessionInvalid);
  });

  it("rejects a tampered session with session_invalid and close 4401", async () => {
    const { cookie } = await issueSession();
    const tampered = cookie.slice(0, -1) + (cookie.endsWith("A") ? "B" : "A");
    const res = await call(upgradeRequest({ cookie: tampered }), envWithoutCoordinator());
    await expectRejected(res, "session_invalid", CloseCode.sessionInvalid);
  });

  it("closes with a bare 4500 when SESSION_SECRET is unusable", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { cookie } = await issueSession();
    const res = await call(upgradeRequest({ cookie }), {
      ...envWithoutCoordinator(),
      SESSION_SECRET: "too-short",
    });
    const client = clientOf(res);
    expect(await client.closed).toEqual({
      code: CloseCode.internalError,
      reason: "internal_error",
    });
    expect(client.frames).toEqual([]);
    expect(errors).toHaveBeenCalledWith(
      JSON.stringify({ event: "ws_upgrade_failed", category: "session_secret_misconfigured" }),
    );
  });
});

describe("Coordinator DO transport", () => {
  it("accepts a valid upgrade and sends session.ready with the session expiry", async () => {
    const { cookie, session } = await issueSession();
    const client = clientOf(await call(upgradeRequest({ cookie })));
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "session.ready",
      sessionExpiresAt: session.expiresAt,
    });

    await runInDurableObject(coordinator(), (_instance, state) => {
      const sockets = state.getWebSockets(session.sessionId);
      expect(sockets).toHaveLength(1);
      expect(state.getTags(sockets[0] as WebSocket)).toEqual([session.sessionId]);
    });
  });

  it("forwards only the internal session id and expiry, never the cookie", () => {
    const request = buildConnectRequest({ sessionId: "a".repeat(43), expiresAt: 123 });
    expect([...request.headers.keys()].sort()).toEqual([
      "upgrade",
      "x-chatpop-session-expires-at",
      "x-chatpop-session-id",
    ]);
  });

  it("answers anything that is not a connect request with 404", async () => {
    const res = await coordinator().fetch("https://coordinator.internal/connect");
    expect(res.status).toBe(404);
    const forged = await coordinator().fetch("https://coordinator.internal/connect", {
      headers: { Upgrade: "websocket", "X-Chatpop-Session-Id": "not-a-session-id" },
    });
    expect(forged.status).toBe(404);
  });

  it("answers the exact PING_FRAME with PONG_FRAME (auto-response)", async () => {
    const client = await connectViaWorker((await issueSession()).cookie);
    client.send(PING_FRAME);
    expect(await client.nextRaw()).toBe(PONG_FRAME);

    await runInDurableObject(coordinator(), (_instance, state) => {
      const pair = state.getWebSocketAutoResponse();
      expect(pair?.request).toBe(PING_FRAME);
      expect(pair?.response).toBe(PONG_FRAME);
    });
  });

  it("answers a differently formatted ping itself", async () => {
    const client = await connectViaWorker((await issueSession()).cookie);
    client.send(`{ "type": "ping", "v":${PROTOCOL_VERSION} }`);
    expect(await client.nextRaw()).toBe(PONG_FRAME);
  });

  it("rejects an oversized frame with frame_too_large and keeps the connection", async () => {
    const client = await connectViaWorker((await issueSession()).cookie);
    const text = "x".repeat(LIMITS.frameMaxBytes);
    client.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.typing", text }));
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "frame_too_large",
      fatal: false,
    });
    // Multi-byte text is measured in UTF-8 bytes, not UTF-16 units.
    client.send(`"${"あ".repeat(Math.ceil(LIMITS.frameMaxBytes / 3))}"`);
    expect((await client.next()) as { code: string }).toMatchObject({ code: "frame_too_large" });

    client.send(PING_FRAME);
    expect(await client.nextRaw()).toBe(PONG_FRAME);
  });

  it.each([
    ["binary", new Uint8Array([1, 2, 3]).buffer, { code: "invalid_frame" }],
    ["not JSON", "hello", { code: "invalid_frame" }],
    ["not an object", "[1,2]", { code: "invalid_frame" }],
    ["unknown type", `{"v":${PROTOCOL_VERSION},"type":"admin.kick"}`, { code: "unknown_event" }],
    [
      "extra field",
      `{"v":${PROTOCOL_VERSION},"type":"queue.cancel","to":"someone"}`,
      { code: "invalid_event", rejected: "queue.cancel" },
    ],
  ])("answers a %s frame with a non-fatal error", async (_label, frame, expected) => {
    const client = await connectViaWorker((await issueSession()).cookie);
    client.send(frame);
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      fatal: false,
      ...expected,
    });
    client.send(PING_FRAME);
    expect(await client.nextRaw()).toBe(PONG_FRAME);
  });

  it("closes with 4000 on a frame of the never-released timed-chat version 7 (QA-01)", async () => {
    const client = await connectViaWorker((await issueSession()).cookie);
    client.send('{"v":7,"type":"queue.join"}');
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "unsupported_version",
      fatal: true,
    });
    expect(await client.closed).toEqual({
      code: CloseCode.protocolError,
      reason: "unsupported_version",
    });
  });

  it("closes with 4000 on a frame of another protocol version", async () => {
    const client = await connectViaWorker((await issueSession()).cookie);
    client.send(JSON.stringify({ v: PROTOCOL_VERSION + 1, type: "queue.join" }));
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "unsupported_version",
      fatal: true,
    });
    expect(await client.closed).toEqual({
      code: CloseCode.protocolError,
      reason: "unsupported_version",
    });
  });

  it("rejects events that are not allowed in IDLE without changing state", async () => {
    const { cookie, session } = await issueSession();
    const client = await connectViaWorker(cookie);
    const matchId = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";

    client.send(`{"v":${PROTOCOL_VERSION},"type":"queue.cancel"}`);
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "invalid_state",
      fatal: false,
      rejected: "queue.cancel",
    });
    client.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        type: "chat.send",
        matchId,
        clientMsgId: "m1",
        text: "hi",
      }),
    );
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "stale_match",
      fatal: false,
      rejected: "chat.send",
      clientMsgId: "m1",
    });

    await runInDurableObject(coordinator(), (_instance, state) => {
      const [ws] = state.getWebSockets(session.sessionId);
      expect(readAttachment(ws as WebSocket)?.state).toBe("IDLE");
    });
  });

  it("replaces the older connection of the same session (newest wins)", async () => {
    const { cookie, session } = await issueSession();
    const first = await connectViaWorker(cookie);
    const second = await connectViaWorker(cookie);

    expect(await first.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "session_replaced",
      fatal: true,
    });
    expect(await first.closed).toEqual({
      code: CloseCode.sessionReplaced,
      reason: "session_replaced",
    });

    second.send(PING_FRAME);
    expect(await second.nextRaw()).toBe(PONG_FRAME);
    await runInDurableObject(coordinator(), (_instance, state) => {
      const open = state
        .getWebSockets(session.sessionId)
        .filter((ws) => ws.readyState === WebSocket.OPEN);
      expect(open).toHaveLength(1);
    });
  });

  it("does not affect connections of other sessions", async () => {
    const a = await connectViaWorker((await issueSession()).cookie);
    await connectViaWorker((await issueSession()).cookie);
    a.send(PING_FRAME);
    expect(await a.nextRaw()).toBe(PONG_FRAME);
    expect(await a.untilPong()).toEqual([]);
  });

  it("rejects connections beyond LIMITS.maxConnections with server_busy and close 4429", async () => {
    const open = await runInDurableObject(
      coordinator(),
      (_instance, state) =>
        state.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN).length,
    );
    for (let i = open; i < LIMITS.maxConnections; i++) {
      await connectViaWorker((await issueSession()).cookie);
    }
    const client = clientOf(await call(upgradeRequest({ cookie: (await issueSession()).cookie })));
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "server_busy",
      fatal: true,
      retryAfterMs: LIMITS.serverBusyRetryAfterMs,
    });
    expect(await client.closed).toEqual({ code: CloseCode.serverBusy, reason: "server_busy" });
  });

  it("cleans up a socket the client closed", async () => {
    const { cookie, session } = await issueSession();
    const client = await connectViaWorker(cookie);
    client.close();
    await client.closed;
    await vi.waitFor(async () => {
      const open = await runInDurableObject(
        coordinator(),
        (_instance, state) =>
          state.getWebSockets(session.sessionId).filter((ws) => ws.readyState === WebSocket.OPEN)
            .length,
      );
      expect(open).toBe(0);
    });
  });
});

describe("session expiry while connected", () => {
  it("closes an idle socket with session_expired and 4401 when the session expires", async () => {
    // Due in 5 s, before any other deadline on the shared instance, so the alarm is armed for it (it is
    // expired at once below: nothing waits for the clock). Heartbeats never wake the DO; only the alarm can
    // end it.
    const { cookie, session } = await issueSession(Date.now() - LIMITS.sessionTtlMs + 5_000);
    const client = await connectViaWorker(cookie);
    const alarm = await runInDurableObject(coordinator(), (_instance, state) =>
      state.storage.getAlarm(),
    );
    expect(alarm).toBe(session.expiresAt);

    client.send(PING_FRAME); // auto-responded: does not extend anything
    expect(await client.nextRaw()).toBe(PONG_FRAME);

    // The session expires now, as the Coordinator sees it (no wait for the clock); the alarm ends it.
    await expireSessionNow(coordinator(), { session });
    await runDurableObjectAlarm(coordinator());
    expect(await client.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "session_expired",
      fatal: true,
    });
    expect(await client.closed).toEqual({
      code: CloseCode.sessionInvalid,
      reason: "session_expired",
    });

    // The alarm re-arms for the remaining live sockets only.
    await runInDurableObject(coordinator(), async (_instance, state) => {
      const next = await state.storage.getAlarm();
      expect(next === null || next > session.expiresAt).toBe(true);
    });
  });
});

describe("ended connections", () => {
  it("marks a replaced socket ended; restores, late frames and late closes skip it", async () => {
    const { session } = await issueSession();
    await runInDurableObject(coordinator(), async (instance, state) => {
      // Sockets opened inside the object stay out of the registry `closeClients()` awaits: their close
      // cannot complete outside this callback. `first` is closed by its replacement, `second` below.
      const inside = (res: Response) => {
        expect(res.status).toBe(101);
        if (!res.webSocket) throw new Error("no WebSocket on the response");
        return new TestClient(res.webSocket);
      };
      const first = inside(await instance.fetch(buildConnectRequest(session)));
      expect((await first.next()).type).toBe("session.ready");
      const [old] = state.getWebSockets(session.sessionId) as [WebSocket];

      const second = inside(await instance.fetch(buildConnectRequest(session)));
      expect((await second.next()).type).toBe("session.ready");
      expect((await first.next()) as { code: string }).toMatchObject({ code: "session_replaced" });

      // Terminal marker: no ids or state left on the old socket.
      expect(old.deserializeAttachment()).toEqual({ av: ATTACHMENT_VERSION, ended: true });

      // A wake-up restores only the new connection.
      const restored = new MatchingCoordinator(state, env)
        .restoreConnections()
        .filter((attachment) => attachment.sessionId === session.sessionId);
      // The session's limit state moved over: two connections counted (I-20).
      expect(restored).toEqual([connected(session, 2)]);

      // A late frame or close of the old socket does not touch the new connection.
      await instance.webSocketMessage(old, `{"v":${PROTOCOL_VERSION},"type":"queue.join"}`);
      await instance.webSocketClose(old, CloseCode.normal, "late");
      const live = state
        .getWebSockets(session.sessionId)
        .filter((ws) => ws.readyState === WebSocket.OPEN);
      expect(live).toHaveLength(1);
      expect(readAttachment(live[0] as WebSocket)).toEqual(connected(session, 2));
      expect(first.frames).toEqual([]);

      second.send(PING_FRAME);
      expect(await second.nextRaw()).toBe(PONG_FRAME);
      void second.close();
    });
  });
});

// Hibernation is emulated here by constructing a new instance over the same sockets; the runtime's real
// eviction and wake-up are verified on Cloudflare (I-35, docs/operations.md §7), not by these local tests.
describe("hibernation restore", () => {
  it("fits a fully populated attachment into the 2,048-byte limit", async () => {
    const id = "A".repeat(43);
    const full: ConnectionAttachment = ConnectionAttachmentSchema.parse({
      av: ATTACHMENT_VERSION,
      sessionId: id,
      sessionExpiresAt: Number.MAX_SAFE_INTEGER,
      state: "MATCHED",
      waitingSince: Number.MAX_SAFE_INTEGER,
      queueExpiresAt: Number.MAX_SAFE_INTEGER,
      matchId: "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
      partnerSessionId: id,
      lastMatchId: "7f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
      lastPartnerSessionId: id,
      // The largest profile: 16 four-byte code points and every other field set.
      profile: {
        nickname: "😀".repeat(16),
        ageGroup: "50plus",
        region: "SI",
        subdivision: "SI-212",
      },
      locale: "zh-Hant",
      previousPartnerSessionId: id,
      limits: {
        frames: { start: Number.MAX_SAFE_INTEGER, count: Number.MAX_SAFE_INTEGER },
        sends: Array.from({ length: LIMITS.messageRate.count }, () => Number.MAX_SAFE_INTEGER),
        errors: { start: Number.MAX_SAFE_INTEGER, count: Number.MAX_SAFE_INTEGER },
        violations: { start: Number.MAX_SAFE_INTEGER, count: Number.MAX_SAFE_INTEGER },
        connects: { start: Number.MAX_SAFE_INTEGER, count: Number.MAX_SAFE_INTEGER },
        lastQueueExitAt: Number.MAX_SAFE_INTEGER,
      },
      passport: {
        country: "SI",
        collect: true,
        share: true,
        sentIn: "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
        decidedIn: "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
      },
    });
    expect(new TextEncoder().encode(JSON.stringify(full)).byteLength).toBeLessThan(2_048);

    await runInDurableObject(coordinator(), (_instance, state) => {
      const [, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
      state.acceptWebSocket(server, ["attachment-size-probe"]);
      // The runtime enforces the limit on serialization.
      server.serializeAttachment(full);
      expect(server.deserializeAttachment()).toEqual(full);
      server.serializeAttachment({ av: ATTACHMENT_VERSION, ended: true });
      server.close(CloseCode.normal, "done");
    });
  });

  it("round-trips the attachment and restores it in a fresh instance", async () => {
    const { cookie, session } = await issueSession();
    const client = await connectViaWorker(cookie);

    await runInDurableObject(coordinator(), (_instance, state) => {
      const [ws] = state.getWebSockets(session.sessionId);
      const raw = (ws as WebSocket).deserializeAttachment();
      expect(raw).toEqual(connected(session, 1));
      expect(JSON.stringify(raw).length).toBeLessThan(2_048);

      // A wake-up after hibernation constructs a new instance over the same sockets.
      const woken = new MatchingCoordinator(state, env);
      expect(woken.restoreConnections()).toContainEqual(connected(session, 1));
      expect((ws as WebSocket).readyState).toBe(WebSocket.OPEN);
    });

    // Hibernation is invisible to the client: the connection keeps working.
    client.send(PING_FRAME);
    expect(await client.nextRaw()).toBe(PONG_FRAME);
    expect(await client.untilPong()).toEqual([]);
  });

  it("closes a socket whose attachment cannot be trusted with 4500", async () => {
    const { cookie, session } = await issueSession();
    const client = await connectViaWorker(cookie);

    await runInDurableObject(coordinator(), (_instance, state) => {
      const [ws] = state.getWebSockets(session.sessionId);
      (ws as WebSocket).serializeAttachment({ sessionId: session.sessionId, state: "LOST" });
      new MatchingCoordinator(state, env);
    });

    expect(await client.closed).toEqual({
      code: CloseCode.internalError,
      reason: "internal_error",
    });
  });
});

describe("no message bodies at rest or in logs", () => {
  it("keeps message text out of attachments, storage and logs", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const marker = "PRIVATE-BODY-7f3a";
    const { cookie, session } = await issueSession();
    const client = await connectViaWorker(cookie);
    const matchId = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";

    client.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        type: "chat.send",
        matchId,
        clientMsgId: "m1",
        text: marker,
      }),
    );
    await client.next();
    client.send(`{"v":${PROTOCOL_VERSION},"type":"chat.send","text":"${marker}","x":`); // malformed
    await client.next();
    client.send(
      JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.send", text: marker.repeat(1_000) }),
    ); // oversized
    await client.next();
    client.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        type: "chat.send",
        matchId,
        clientMsgId: "m2",
        text: "‮",
      }),
    );
    await client.next();

    await runInDurableObject(coordinator(), async (_instance, state) => {
      for (const ws of state.getWebSockets()) {
        const attachment = JSON.stringify(ws.deserializeAttachment());
        expect(attachment).not.toContain(marker);
        expect(attachment).not.toContain(cookie);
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
      expect(limitRows).not.toContain(cookie);
      expect(state.getWebSockets(session.sessionId)).toHaveLength(1);
    });

    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(logged).not.toContain(marker);
    expect(logged).not.toContain(session.sessionId);
  });
});
