import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import { buildConnectRequest } from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { createSessionToken, type Session } from "../../../src/server/session";
import { CloseCode, decodeServerEvent } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// Many clients at once on one Coordinator (I-23): simultaneous joins are paired exactly once, several
// pairs relay in parallel without crossing, and a client flooding malformed or forged frames in between
// changes nothing for the pairs. Absence checks follow a known round trip (a ping answered by the DO).

const TEST_SECRET = "integration-test-session-secret-0123456789";
const JOIN = '{"v":11,"type":"queue.join"}';
/** Not byte-identical to the auto-responded heartbeat, so the DO itself answers it, in frame order. */
const DO_PING = '{"type":"ping","v":11}';

type Stub = DurableObjectStub<MatchingCoordinator>;

class TestClient {
  readonly frames: string[] = [];
  readonly closed: Promise<number>;
  private waiters: (() => void)[] = [];

  constructor(
    readonly ws: WebSocket,
    readonly session: Session,
  ) {
    this.closed = new Promise((resolve) => {
      ws.addEventListener("close", (event) => {
        resolve(event.code);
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

  send(frame: string | ArrayBuffer): void {
    this.ws.send(frame);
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
});

let instances = 0;
function freshCoordinator(): Stub {
  return env.MATCHING_COORDINATOR.getByName(`concurrency-test-${Date.now()}-${++instances}`);
}

async function connect(stub: Stub): Promise<TestClient> {
  const { session } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
  const res = await stub.fetch(buildConnectRequest(session));
  expect(res.status).toBe(101);
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  const client = new TestClient(res.webSocket, session);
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

describe("many clients on one Coordinator", () => {
  it("pairs simultaneous joins exactly once: disjoint pairs, nobody twice or alone", async () => {
    const stub = freshCoordinator();
    const all = await Promise.all(Array.from({ length: 12 }, () => connect(stub)));
    const matchIds = await joinAll(all);

    const members = new Map<string, TestClient[]>();
    matchIds.forEach((matchId, i) => {
      members.set(matchId, [...(members.get(matchId) ?? []), all[i] as TestClient]);
    });
    expect(members.size).toBe(6);
    for (const pair of members.values()) {
      expect(pair).toHaveLength(2);
      expect(pair[0]?.session.sessionId).not.toBe(pair[1]?.session.sessionId);
    }
    // Nobody got a second match or anything else.
    for (const client of all) expect(await client.untilPong()).toEqual([]);
  });

  it("relays every pair in parallel without crossing, even with a flooding client in between", async () => {
    const stub = freshCoordinator();
    const all = await Promise.all(Array.from({ length: 8 }, () => connect(stub)));
    const matchIds = await joinAll(all);
    const mallory = await connect(stub);

    const marker = (i: number, n: number) => `concurrency-marker-client${i}-msg${n}`;
    const forged = "concurrency-forged-text-never-delivered";
    for (let n = 0; n < 3; n++) {
      all.forEach((client, i) => {
        client.send(
          JSON.stringify({
            v: 11,
            type: "chat.send",
            matchId: matchIds[i],
            clientMsgId: `cid-client${i}-msg${n}`,
            text: marker(i, n),
          }),
        );
      });
      // Interleaved junk and forgeries against every live match id, from a session in none of them.
      mallory.send(new Uint8Array([0xff]).buffer);
      mallory.send("{not json");
      for (const matchId of new Set(matchIds)) {
        mallory.send(
          JSON.stringify({
            v: 11,
            type: "chat.send",
            matchId,
            clientMsgId: "forged",
            text: forged,
          }),
        );
      }
    }

    // Each client got exactly its partner's messages, in order, and acks for its own.
    for (const [i, client] of all.entries()) {
      const partner = matchIds.findIndex((id, j) => j !== i && id === matchIds[i]);
      const events = await client.untilPong();
      const messages = events.filter((event) => event.type === "chat.message");
      expect(messages.map((event) => (event as { text: string }).text)).toEqual([
        marker(partner, 0),
        marker(partner, 1),
        marker(partner, 2),
      ]);
      expect(events.filter((event) => event.type === "chat.ack")).toHaveLength(3);
      expect(
        events.filter((event) => event.type !== "chat.message" && event.type !== "chat.ack"),
      ).toEqual([]);
      expect(JSON.stringify(events)).not.toContain(forged);
    }

    // Mallory only ever got errors (some dropped by the error-reply cap), never a message or match. The
    // pong is not an error reply, so it is answered despite the cap: everything before it has arrived.
    const answers = await mallory.untilPong();
    expect(answers.length).toBeGreaterThan(0);
    expect(answers.every((event) => event.type === "error")).toBe(true);
    expect(JSON.stringify(answers)).not.toContain("concurrency-marker");

    // Nothing was stored for any of it.
    const tables = await runInDurableObject(stub, async (_instance, state) =>
      state.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .map((row) => row.name)
        .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_")),
    );
    expect(tables).toEqual(["session_limits"]);
  });
});
