import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  ATTACHMENT_VERSION,
  buildConnectRequest,
  readAttachment,
  readSocket,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { emptyLimitState } from "../../../src/server/security/rate-limit";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// The optional top-screen profile (#80) over real sockets, on a fresh Coordinator instance per test:
// it reaches the partner in match.found, the chat language filters candidates, an invalid profile is
// refused, and attachments of the previous format are still read after a deploy.

const TEST_SECRET = "integration-test-session-secret-0123456789";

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

  chat(matchId: string, clientMsgId: string, text: string): void {
    this.send(JSON.stringify({ v: 2, type: "chat.send", matchId, clientMsgId, text }));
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
  return env.MATCHING_COORDINATOR.getByName(`profile-test-${Date.now()}-${++instances}`);
}

async function connect(stub: Stub, session?: Session): Promise<TestClient> {
  const s =
    session ?? (await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs)).session;
  const res = await stub.fetch(buildConnectRequest(s));
  expect(res.status).toBe(101);
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  const client = new TestClient(res.webSocket, s);
  clients.push(client);
  expect((await client.next()).type).toBe("session.ready");
  return client;
}

/** Give the DO a moment to deliver anything it might (wrongly) still send. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

const join = (profile?: object) =>
  JSON.stringify(profile ? { v: 2, type: "queue.join", profile } : { v: 2, type: "queue.join" });

describe("profile", () => {
  it("hands each side the other's profile in match.found, keeping it only while waiting", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const pa = { nickname: "そら", ageGroup: "20s", region: "JP", language: "ja" };
    a.send(join(pa));
    expect((await a.next()).type).toBe("queue.waiting");
    await runInDurableObject(stub, (_instance, state) => {
      const waiting = state
        .getWebSockets()
        .map((ws) => readAttachment(ws))
        .find((attachment) => attachment?.state === "WAITING");
      expect(waiting?.profile).toEqual(pa);
    });

    b.send(join({ region: "US" }));
    expect((await b.next()).type).toBe("queue.waiting");
    const toB = await b.next();
    expect(toB).toMatchObject({ type: "match.found", partner: pa });
    expect(await a.next()).toMatchObject({ type: "match.found", partner: { region: "US" } });

    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets())
        expect(readAttachment(ws)?.profile ?? null).toBeNull();
    });
  });

  it("pairs two set chat languages only when they are equal", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    a.send(join({ language: "ja" }));
    expect((await a.next()).type).toBe("queue.waiting");
    b.send(join({ language: "en" }));
    expect((await b.next()).type).toBe("queue.waiting");
    await settle();
    expect(a.frames).toEqual([]);
    expect(b.frames).toEqual([]);

    c.send(join({ language: "en" }));
    expect((await c.next()).type).toBe("queue.waiting");
    expect((await c.next()).type).toBe("match.found");
    expect((await b.next()).type).toBe("match.found");
    await settle();
    expect(a.frames).toEqual([]);
  });

  it("refuses a join whose profile is invalid, without queueing it", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(join({ nickname: "x".repeat(17) }));
    expect(await a.next()).toMatchObject({ type: "error", code: "invalid_event" });
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets()) expect(readAttachment(ws)?.state).toBe("IDLE");
    });
  });

  it("reads a previous-format (v2) attachment after a deploy as one without a profile", async () => {
    const stub = freshCoordinator();
    await runInDurableObject(stub, (_instance, state) => {
      const [, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
      state.acceptWebSocket(server, ["v2-probe"]);
      const v2 = {
        av: 2,
        sessionId: "A".repeat(43),
        sessionExpiresAt: Date.now() + 60_000,
        state: "IDLE",
        waitingSince: null,
        queueExpiresAt: null,
        matchId: null,
        partnerSessionId: null,
        lastMatchId: null,
        lastPartnerSessionId: null,
        limits: emptyLimitState(),
      };
      server.serializeAttachment(v2);
      const record = readSocket(server);
      expect(record.kind).toBe("live");
      if (record.kind === "live") {
        expect(record.attachment).toEqual({ ...v2, av: ATTACHMENT_VERSION, profile: null });
      }
      server.serializeAttachment({ av: 2, ended: true });
      expect(readSocket(server).kind).toBe("ended");
      server.close(1000, "done");
    });
  });
});
