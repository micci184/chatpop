import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  ATTACHMENT_VERSION,
  buildConnectRequest,
  newPassportState,
  readAttachment,
  readSocket,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { emptyLimitState } from "../../../src/server/security/rate-limit";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// The optional top-screen profile (#80) over real sockets, on a fresh Coordinator instance per test:
// it reaches the partner in match.found, the display language is a hint never passed on, an invalid profile is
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
    this.send(JSON.stringify({ v: 12, type: "chat.send", matchId, clientMsgId, text }));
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

const join = (profile?: object, locale?: string) =>
  JSON.stringify({
    v: 12,
    type: "queue.join",
    ...(profile && { profile }),
    ...(locale && { locale }),
  });

describe("profile", () => {
  it("hands each side the other's profile in match.found, keeping it only while waiting", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const pa = { nickname: "そら", ageGroup: "20s", region: "JP" };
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

  // TRANS-02: the sender's consent to translation travels with the profile, one way per side.
  it("hands on the translation consent only from the side that gave it", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    a.send(join({ allowTranslation: true }));
    expect((await a.next()).type).toBe("queue.waiting");
    b.send(join({}));
    expect((await b.next()).type).toBe("queue.waiting");
    expect(await b.next()).toMatchObject({
      type: "match.found",
      partner: { allowTranslation: true },
    });
    const toA = await a.next();
    expect(toA).toMatchObject({ type: "match.found", partner: {} });
    expect(toA).not.toHaveProperty("partner.allowTranslation");
  });

  it.each([false, "yes", 1])("refuses a translation consent of %j", async (value) => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(join({ allowTranslation: value } as never));
    expect(await a.next()).toMatchObject({ type: "error", code: "invalid_event" });
  });

  it("keeps the display language only while waiting and never passes it on", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    a.send(join(undefined, "ko"));
    expect((await a.next()).type).toBe("queue.waiting");
    await runInDurableObject(stub, (_instance, state) => {
      const waiting = state
        .getWebSockets()
        .map((ws) => readAttachment(ws))
        .find((attachment) => attachment?.state === "WAITING");
      expect(waiting?.locale).toBe("ko");
    });
    // No display language on b's side: paired at once with anyone.
    b.send(join());
    expect((await b.next()).type).toBe("queue.waiting");
    const toB = await b.next();
    const toA = await a.next();
    expect(toB).toMatchObject({ type: "match.found", partner: {} });
    expect(toA).toMatchObject({ type: "match.found", partner: {} });
    expect(JSON.stringify([toA, toB])).not.toMatch(/locale|"ko"/);
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets()) expect(readAttachment(ws)?.locale ?? null).toBeNull();
    });
  });

  it("keeps different display languages apart until the window ends, then pairs them by alarm", async () => {
    const stub = freshCoordinator();
    await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
      instance.localePreferenceMs = 600;
    });
    const [a, b, c] = [await connect(stub), await connect(stub), await connect(stub)];
    a.send(join(undefined, "en"));
    expect((await a.next()).type).toBe("queue.waiting");
    b.send(join(undefined, "ja"));
    expect((await b.next()).type).toBe("queue.waiting");
    await settle();
    expect(a.frames).toEqual([]);
    expect(b.frames).toEqual([]);
    // A same-language joiner is paired at once.
    c.send(join(undefined, "ja"));
    expect((await c.next()).type).toBe("queue.waiting");
    expect((await c.next()).type).toBe("match.found");
    expect((await b.next()).type).toBe("match.found");
    // a, alone with no one to pair, keeps waiting; a joiner of any language after its window takes it.
    const d = await connect(stub);
    await new Promise((resolve) => setTimeout(resolve, 600));
    d.send(join(undefined, "ko"));
    expect((await d.next()).type).toBe("queue.waiting");
    expect((await d.next()).type).toBe("match.found");
    expect((await a.next()).type).toBe("match.found");
  });

  it("pairs two waiters of different languages by itself when the first window ends", async () => {
    const stub = freshCoordinator();
    await runInDurableObject<MatchingCoordinator, void>(stub, (instance) => {
      instance.localePreferenceMs = 400;
    });
    const [a, b] = [await connect(stub), await connect(stub)];
    a.send(join(undefined, "en"));
    expect((await a.next()).type).toBe("queue.waiting");
    b.send(join(undefined, "zh-Hant"));
    expect((await b.next()).type).toBe("queue.waiting");
    await settle();
    expect(a.frames).toEqual([]);
    // Nobody else joins: the alarm armed for a's window end pairs them.
    expect((await a.next()).type).toBe("match.found");
    expect((await b.next()).type).toBe("match.found");
  });

  it("hands on the subdivision with the country after the match, and nothing before it", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const pa = { ageGroup: "30s", region: "JP", subdivision: "JP-47" };
    a.send(join(pa));
    expect((await a.next()).type).toBe("queue.waiting");
    b.send(join({ region: "US", subdivision: "US-CA" }));
    expect((await b.next()).type).toBe("queue.waiting");
    expect(await b.next()).toMatchObject({ type: "match.found", partner: pa });
    expect(await a.next()).toMatchObject({
      type: "match.found",
      partner: { region: "US", subdivision: "US-CA" },
    });
  });

  it.each([
    ["without a country", { subdivision: "JP-13" }],
    ["of another country", { region: "US", subdivision: "JP-13" }],
    ["with other", { region: "other", subdivision: "JP-13" }],
    ["unknown", { region: "JP", subdivision: "JP-99" }],
  ])("refuses a subdivision %s, without queueing it", async (_name, profile) => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(join(profile));
    expect(await a.next()).toMatchObject({ type: "error", code: "invalid_event" });
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets()) expect(readAttachment(ws)?.state).toBe("IDLE");
    });
  });

  it("refuses a display language outside the list", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(join(undefined, "de"));
    expect(await a.next()).toMatchObject({ type: "error", code: "invalid_event" });
  });

  it("refuses the removed conversation language in a profile", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    a.send(join({ language: "ja" }));
    expect(await a.next()).toMatchObject({ type: "error", code: "invalid_event" });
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
        expect(record.attachment).toEqual({
          ...v2,
          av: ATTACHMENT_VERSION,
          passport: newPassportState(),
          profile: null,
          locale: null,
          previousPartnerSessionId: null,
        });
      }
      server.serializeAttachment({ av: 2, ended: true });
      expect(readSocket(server).kind).toBe("ended");
      server.close(1000, "done");
    });
  });

  it("reads a v3 attachment after a deploy, dropping the removed conversation language", async () => {
    const stub = freshCoordinator();
    await runInDurableObject(stub, (_instance, state) => {
      const [, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
      state.acceptWebSocket(server, ["v3-probe"]);
      const now = Date.now();
      const v3 = {
        av: 3,
        sessionId: "A".repeat(43),
        sessionExpiresAt: now + 60_000,
        state: "WAITING",
        waitingSince: now,
        queueExpiresAt: now + 30_000,
        matchId: null,
        partnerSessionId: null,
        lastMatchId: null,
        lastPartnerSessionId: null,
        profile: { nickname: "そら", language: "ja" },
        limits: emptyLimitState(),
      };
      server.serializeAttachment(v3);
      const record = readSocket(server);
      expect(record.kind).toBe("live");
      if (record.kind === "live") {
        expect(record.attachment).toEqual({
          ...v3,
          av: ATTACHMENT_VERSION,
          passport: newPassportState(),
          profile: { nickname: "そら" },
          locale: null,
          previousPartnerSessionId: null,
        });
      }
      server.serializeAttachment({ av: 3, ended: true });
      expect(readSocket(server).kind).toBe("ended");
      server.close(1000, "done");
    });
  });

  it("reads a v4 attachment after a deploy as one without a previous partner", async () => {
    const stub = freshCoordinator();
    await runInDurableObject(stub, (_instance, state) => {
      const [, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
      state.acceptWebSocket(server, ["v4-probe"]);
      const now = Date.now();
      const v4 = {
        av: 4,
        sessionId: "A".repeat(43),
        sessionExpiresAt: now + 60_000,
        state: "WAITING",
        waitingSince: now,
        queueExpiresAt: now + 30_000,
        matchId: null,
        partnerSessionId: null,
        lastMatchId: null,
        lastPartnerSessionId: null,
        profile: { region: "JP", subdivision: "JP-13" },
        locale: "ja",
        limits: emptyLimitState(),
      };
      server.serializeAttachment(v4);
      const record = readSocket(server);
      expect(record.kind).toBe("live");
      if (record.kind === "live") {
        expect(record.attachment).toEqual({
          ...v4,
          av: ATTACHMENT_VERSION,
          passport: newPassportState(),
          previousPartnerSessionId: null,
        });
      }
      server.serializeAttachment({ av: 4, ended: true });
      expect(readSocket(server).kind).toBe("ended");
      server.close(1000, "done");
    });
  });

  it("reads v5, v6 and v7 attachments after a deploy; v6's chat end time is dropped and the chat goes on", async () => {
    const stub = freshCoordinator();
    await runInDurableObject(stub, (_instance, state) => {
      const [, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
      state.acceptWebSocket(server, ["v6-probe"]);
      const now = Date.now();
      const v5 = {
        av: 5,
        sessionId: "A".repeat(43),
        sessionExpiresAt: now + 60_000,
        state: "MATCHED",
        waitingSince: null,
        queueExpiresAt: null,
        matchId: "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
        partnerSessionId: "B".repeat(43),
        lastMatchId: null,
        lastPartnerSessionId: null,
        profile: null,
        locale: null,
        previousPartnerSessionId: null,
        limits: emptyLimitState(),
      };
      for (const raw of [v5, { ...v5, av: 6, endsAt: now + 300_000 }, { ...v5, av: 7 }]) {
        server.serializeAttachment(raw);
        const record = readSocket(server);
        expect(record.kind).toBe("live");
        if (record.kind === "live") {
          // No Passport state before v8: no country and both flags off, so nothing is issued.
          expect(record.attachment).toEqual({
            ...v5,
            av: ATTACHMENT_VERSION,
            passport: newPassportState(),
          });
        }
      }
      for (const av of [5, 6, 7]) {
        server.serializeAttachment({ av, ended: true });
        expect(readSocket(server).kind).toBe("ended");
      }
      server.close(1000, "done");
    });
  });
});
