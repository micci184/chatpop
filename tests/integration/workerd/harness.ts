import { env, runInDurableObject } from "cloudflare:test";
import { expect } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  type ConnectionAttachment,
  readAttachment,
  writeAttachment,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { createSessionToken, type Session } from "../../../src/server/session";
import type { CountryCode } from "../../../src/shared/geo";
import {
  CloseCode,
  decodeServerEvent,
  PING_FRAME,
  PROTOCOL_VERSION,
} from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Shared harness of the Workers integration tests (CLEAN-14): a client socket with a frame queue, sessions,
// fresh Coordinator instances, connecting and pairing. Absence checks use `untilPong()`, a round trip the
// Durable Object answers itself, never a fixed sleep (docs/testing.md, "Writing deterministic tests").

/** Test-only key; real values live in `.dev.vars` / `wrangler secret`. */
export const TEST_SECRET = "integration-test-session-secret-0123456789";

export const JOIN = JSON.stringify({ v: PROTOCOL_VERSION, type: "queue.join" });
export const CANCEL = JSON.stringify({ v: PROTOCOL_VERSION, type: "queue.cancel" });
/** Not byte-identical to the auto-responded heartbeat (PING_FRAME), so the DO itself answers it, in frame order. */
export const DO_PING = JSON.stringify({ type: "ping", v: PROTOCOL_VERSION });
if (DO_PING === PING_FRAME)
  throw new Error("DO_PING must differ from the auto-responded PING_FRAME");

export type Stub = DurableObjectStub<MatchingCoordinator>;

/** How long `next()` waits for a frame by default. */
const NEXT_TIMEOUT_MS = 2_000;

/** A client socket with a queue of received frames and the close it ended with. */
export class TestClient {
  readonly frames: (string | ArrayBuffer)[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private waiters: (() => void)[] = [];

  constructor(
    readonly ws: WebSocket,
    private readonly ownSession?: Session,
    /** Default deadline of `next()` / `nextRaw()`. */
    readonly timeoutMs = NEXT_TIMEOUT_MS,
  ) {
    this.closed = new Promise((resolve) => {
      ws.addEventListener("close", (event) => {
        resolve({ code: event.code, reason: event.reason });
        this.wake();
      });
    });
    ws.addEventListener("message", (event) => {
      this.frames.push(event.data as string | ArrayBuffer);
      this.wake();
    });
    ws.accept();
  }

  /** The session this socket was connected with (only for clients connected straight to the DO). */
  get session(): Session {
    if (!this.ownSession) throw new Error("this client was connected without a known session");
    return this.ownSession;
  }

  private wake(): void {
    for (const waiter of this.waiters.splice(0)) waiter();
  }

  /** The next raw text frame (fails after `timeoutMs`, or on a binary frame). */
  async nextRaw(timeoutMs = this.timeoutMs): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (this.frames.length === 0) {
      if (Date.now() > deadline) throw new Error("no frame received");
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
    const frame = this.frames.shift();
    if (typeof frame !== "string") throw new Error("expected a text frame");
    return frame;
  }

  /** The next frame, validated with the shared server-event schema. */
  async next(timeoutMs = this.timeoutMs): Promise<ServerEvent> {
    return decode(await this.nextRaw(timeoutMs));
  }

  /** The next event of `type`, skipping any other. */
  async take<T extends ServerEvent["type"]>(type: T): Promise<Extract<ServerEvent, { type: T }>> {
    for (;;) {
      const event = await this.next();
      if (event.type === type) return event as Extract<ServerEvent, { type: T }>;
    }
  }

  /** Every frame received so far, decoded, and the queue emptied. */
  drain(): ServerEvent[] {
    return this.frames.splice(0).map((frame) => {
      if (typeof frame !== "string") throw new Error("expected a text frame");
      return decode(frame);
    });
  }

  /**
   * Every event received before the answer to a DO-handled ping. The DO handles frames one at a time and
   * each socket delivers in order, so anything caused by earlier frames arrives before the pong: an empty
   * result proves nothing else was sent, without depending on timing. The ping is one more incoming frame
   * for this session's frame-rate limit and changes nothing else.
   */
  async untilPong(): Promise<ServerEvent[]> {
    this.send(DO_PING);
    const before: ServerEvent[] = [];
    for (;;) {
      const event = await this.next();
      if (event.type === "pong") return before;
      before.push(event);
    }
  }

  send(frame: string | ArrayBuffer): void {
    this.ws.send(frame);
  }

  sendJson(value: unknown): void {
    this.send(JSON.stringify(value));
  }

  chat(matchId: string, clientMsgId: string, text = "hello"): void {
    this.sendJson({ v: PROTOCOL_VERSION, type: "chat.send", matchId, clientMsgId, text });
  }

  leave(matchId: string): void {
    this.sendJson({ v: PROTOCOL_VERSION, type: "chat.leave", matchId });
  }

  block(matchId: string): void {
    this.sendJson({ v: PROTOCOL_VERSION, type: "chat.block", matchId });
  }

  report(matchId: string, reason = "harassment"): void {
    this.sendJson({ v: PROTOCOL_VERSION, type: "chat.report", matchId, reason });
  }

  /** Close from the client side and wait until the server has completed the handshake. */
  async close(): Promise<void> {
    try {
      this.ws.close(CloseCode.normal, "done");
    } catch {
      // already closed
    }
    await this.closed;
  }
}

function decode(frame: string): ServerEvent {
  const decoded = decodeServerEvent(frame);
  if (!decoded.ok) throw new Error(`invalid server frame: ${decoded.code}`);
  return decoded.event;
}

const clients: TestClient[] = [];

/** Close the client when the test ends (`closeClients()` in `afterEach`). */
export function register<T extends TestClient>(client: T): T {
  clients.push(client);
  return client;
}

/** Close every client of the test that just ended; call it from `afterEach`. */
export async function closeClients(): Promise<void> {
  await Promise.all(clients.splice(0).map((client) => client.close()));
}

/**
 * Assert that none of `clients` received anything more: each completes a round trip (`untilPong()`) and
 * nothing may arrive before its pong. Only for open sockets; a closed one has its frames final.
 */
export async function expectSilent(...clients: TestClient[]): Promise<void> {
  expect(await Promise.all(clients.map((client) => client.untilPong()))).toEqual(
    clients.map(() => []),
  );
}

export async function newSession(issuedAt = Date.now()): Promise<Session> {
  return (await createSessionToken(TEST_SECRET, issuedAt, LIMITS.sessionTtlMs)).session;
}

/** Turns off the requeue cooldown (I-20), for tests about something else. */
export function noRequeueCooldown(instance: MatchingCoordinator): void {
  instance.rateLimits = { ...instance.rateLimits, requeueCooldownMs: 0 };
}

/** A Coordinator instance of its own, so no state leaks between tests (or test files running at once). */
export function freshCoordinator(): Stub;
/** The same, with `setup` run inside the instance before it is returned. */
export function freshCoordinator(setup: (instance: MatchingCoordinator) => void): Promise<Stub>;
export function freshCoordinator(
  setup?: (instance: MatchingCoordinator) => void,
): Stub | Promise<Stub> {
  const stub = env.MATCHING_COORDINATOR.getByName(`test-${crypto.randomUUID()}`);
  if (!setup) return stub;
  return runInDurableObject<MatchingCoordinator, void>(stub, setup).then(() => stub);
}

export interface ConnectOptions {
  /** The connection country the Worker would pass on (PASS-02). */
  country?: CountryCode | null;
  /** Deadline of the client's `next()`. */
  timeoutMs?: number;
}

/** Upgrade straight to the DO without reading anything (`session.ready` is left in the queue). */
export async function upgrade(
  stub: Stub,
  session?: Session,
  options: ConnectOptions = {},
): Promise<TestClient> {
  const s = session ?? (await newSession());
  const res = await stub.fetch(buildConnectRequest(s, options.country ?? null));
  expect(res.status).toBe(101);
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  return register(new TestClient(res.webSocket, s, options.timeoutMs));
}

/** Connect `session` (a new one by default) straight to the DO and consume `session.ready`. */
export async function connect(
  stub: Stub,
  session?: Session,
  options: ConnectOptions = {},
): Promise<TestClient> {
  const client = await upgrade(stub, session, options);
  expect((await client.next()).type).toBe("session.ready");
  return client;
}

export interface PairOptions {
  /** The join frames of `a` and `b` (`JOIN` by default). */
  joins?: [string, string];
  /** What `a` must see as its partner (`{}`: no profile, no country). */
  partner?: unknown;
}

/** Join `a` then `b` and return the match id both received. */
export async function pair(
  a: TestClient,
  b: TestClient,
  options: PairOptions = {},
): Promise<string> {
  const [joinA, joinB] = options.joins ?? [JOIN, JOIN];
  a.send(joinA);
  expect((await a.next()).type).toBe("queue.waiting");
  b.send(joinB);
  expect((await b.next()).type).toBe("queue.waiting");
  const found = await b.next();
  expect(found.type).toBe("match.found");
  const { matchId } = found as { matchId: string };
  expect(await a.next()).toEqual({
    v: PROTOCOL_VERSION,
    type: "match.found",
    matchId,
    partner: "partner" in options ? options.partner : {},
  });
  return matchId;
}

/** Every client joins in the same tick; returns each client's matchId once all are paired. */
export async function joinAll(all: TestClient[]): Promise<string[]> {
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

/** The attachment of the client's live socket in the instance, or null if it has none. */
export function attachment(stub: Stub, client: TestClient): Promise<ConnectionAttachment | null> {
  return runInDurableObject(stub, (_instance, state) => {
    const live = state
      .getWebSockets(client.session.sessionId)
      .map((ws) => readAttachment(ws))
      .filter((a) => a !== null);
    return live[0] ?? null;
  });
}

/**
 * Let the client's session expire now, as the Coordinator sees it: it reads `sessionExpiresAt` from the
 * live attachment (alarm and every frame). The scheduled alarm is left as it is; run it with
 * `runDurableObjectAlarm`.
 */
export function expireSessionNow(stub: Stub, client: { readonly session: Session }): Promise<void> {
  return runInDurableObject(stub, (_instance, state) => {
    for (const ws of state.getWebSockets(client.session.sessionId)) {
      const current = readAttachment(ws);
      if (current) writeAttachment(ws, { ...current, sessionExpiresAt: Date.now() - 1 });
    }
  });
}
