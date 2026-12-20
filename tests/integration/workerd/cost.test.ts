import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import { buildConnectRequest } from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// QA-01 (#106): what one chat costs the Coordinator, measured locally in workerd (never against a deployed
// environment). Counted per phase: incoming WebSocket messages (each one a Durable Object request),
// alarm writes (set / delete) and storage writes (SQL INSERT / UPDATE / DELETE). The numbers are printed
// as `[QA-01]` and recorded in docs/operations.md §5.

const TEST_SECRET = "integration-test-session-secret-0123456789";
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
  async take<T extends ServerEvent["type"]>(type: T): Promise<Extract<ServerEvent, { type: T }>> {
    for (;;) {
      const event = await this.next();
      if (event.type === type) return event as Extract<ServerEvent, { type: T }>;
    }
  }
  send(frame: unknown): void {
    this.ws.send(JSON.stringify(frame));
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

async function connect(stub: Stub): Promise<TestClient> {
  const { session }: { session: Session } = await createSessionToken(
    TEST_SECRET,
    Date.now(),
    LIMITS.sessionTtlMs,
  );
  const res = await stub.fetch(buildConnectRequest(session));
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  const client = new TestClient(res.webSocket);
  clients.push(client);
  expect((await client.next()).type).toBe("session.ready");
  return client;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

interface Counts {
  messages: number;
  alarmWrites: number;
  storageWrites: number;
}

/** Counts incoming messages, alarm writes and SQL writes on the Coordinator from now on. */
async function meter(stub: Stub): Promise<() => Promise<Counts>> {
  const counts: Counts = { messages: 0, alarmWrites: 0, storageWrites: 0 };
  await runInDurableObject(stub, (instance: MatchingCoordinator, state) => {
    const original = instance.webSocketMessage.bind(instance);
    instance.webSocketMessage = (ws, message) => {
      counts.messages += 1;
      return original(ws, message);
    };
    const setAlarm = state.storage.setAlarm.bind(state.storage);
    const deleteAlarm = state.storage.deleteAlarm.bind(state.storage);
    vi.spyOn(state.storage, "setAlarm").mockImplementation((...args) => {
      counts.alarmWrites += 1;
      return setAlarm(...args);
    });
    vi.spyOn(state.storage, "deleteAlarm").mockImplementation((...args) => {
      counts.alarmWrites += 1;
      return deleteAlarm(...args);
    });
    const exec = state.storage.sql.exec.bind(state.storage.sql);
    vi.spyOn(state.storage.sql, "exec").mockImplementation((query, ...bindings) => {
      if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(query)) counts.storageWrites += 1;
      return exec(query, ...bindings);
    });
  });
  let last: Counts = { ...counts };
  return async () => {
    await settle();
    const delta = {
      messages: counts.messages - last.messages,
      alarmWrites: counts.alarmWrites - last.alarmWrites,
      storageWrites: counts.storageWrites - last.storageWrites,
    };
    last = { ...counts };
    return delta;
  };
}

describe("cost of one chat (QA-01)", () => {
  // TRANS-02: the translation consent rides in the profile; translating never goes through the Coordinator.
  it("adds no storage write for a chat with translation allowed on both sides", async () => {
    const stub = env.MATCHING_COORDINATOR.getByName(`cost-translation-${Date.now()}`);
    const a = await connect(stub);
    const b = await connect(stub);
    const phase = await meter(stub);
    const profile = { allowTranslation: true } as const;
    a.send({ v: 12, type: "queue.join", locale: "ja", profile });
    await a.take("queue.waiting");
    b.send({ v: 12, type: "queue.join", locale: "ja", profile });
    const found = await b.take("match.found");
    await a.take("match.found");
    expect((await phase()).storageWrites).toBe(0);
    for (const [side, client] of [a, b].entries()) {
      client.send({
        v: 12,
        type: "chat.send",
        matchId: found.matchId,
        clientMsgId: `t-${side}`,
        text: "hello",
      });
      await client.take("chat.ack");
    }
    expect(await phase()).toEqual({ messages: 2, alarmWrites: 0, storageWrites: 0 });
    await a.close();
    await b.close();
  });

  it("adds no alarm or storage write per message or reaction; only joins, ends and closes do", async () => {
    const stub = env.MATCHING_COORDINATOR.getByName(`cost-test-${Date.now()}`);
    const a = await connect(stub);
    const b = await connect(stub);
    const phase = await meter(stub);
    const rows: Record<string, Counts> = {};

    a.send({ v: 12, type: "queue.join", locale: "ja" });
    await a.take("queue.waiting");
    b.send({ v: 12, type: "queue.join", locale: "ja" });
    const found = await b.take("match.found");
    await a.take("match.found");
    const { matchId } = found;
    rows.joinAndMatch = await phase();

    const MESSAGES = 8;
    for (let n = 0; n < MESSAGES; n++) {
      for (const [side, client] of [a, b].entries()) {
        client.send({
          v: 12,
          type: "chat.send",
          matchId,
          clientMsgId: `m-${side}-${n}`,
          text: `hi ${n}`,
        });
        await client.take("chat.ack");
      }
    }
    rows.messages = await phase();

    const REACTIONS = 3;
    for (let n = 0; n < REACTIONS; n++) {
      if (n > 0) await new Promise((resolve) => setTimeout(resolve, LIMITS.reactionMinIntervalMs));
      for (const client of [a, b]) {
        client.send({
          v: 12,
          type: "chat.react",
          matchId,
          clientReactionId: `r-${n}`,
          reaction: "pop",
        });
        await client.take("chat.reacted");
      }
    }
    rows.reactions = await phase();

    a.send({ v: 12, type: "chat.leave", matchId });
    await a.take("chat.ended");
    await b.take("chat.ended");
    rows.leave = await phase();

    await a.close();
    await b.close();
    rows.disconnect = await phase();

    console.log(`[QA-01] one chat: ${JSON.stringify(rows)}`);
    // Each frame is one request; relaying never touches storage or the alarm.
    expect(rows.messages).toEqual({ messages: MESSAGES * 2, alarmWrites: 0, storageWrites: 0 });
    expect(rows.reactions).toEqual({ messages: REACTIONS * 2, alarmWrites: 0, storageWrites: 0 });
    // Joining, matching and ending re-arm the single alarm a few times at most.
    expect(rows.joinAndMatch.messages).toBe(2);
    expect(rows.joinAndMatch.alarmWrites).toBeLessThanOrEqual(2);
    expect(rows.joinAndMatch.storageWrites).toBe(0);
    expect(rows.leave.alarmWrites).toBeLessThanOrEqual(1);
    expect(rows.leave.storageWrites).toBe(0);
    // Closing saves each session's limit state once (docs/threat-model.md "Cost increase").
    expect(rows.disconnect.storageWrites).toBeLessThanOrEqual(2);
    expect(rows.disconnect.alarmWrites).toBeLessThanOrEqual(2);
  });
});
