import { mkdirSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, totalmem } from "node:os";
import { expect, test } from "@playwright/test";
import { LIMITS } from "../../src/config/limits";
import { SESSION_COOKIE_NAME } from "../../src/server/session/cookie";
import { createSessionToken } from "../../src/server/session/token";
import {
  CloseCode,
  decodeServerEvent,
  PROTOCOL_VERSION,
  websocketUrl,
} from "../../src/shared/protocol";
import type { ServerEvent } from "../../src/shared/types";
import { E2E_SESSION_SECRET } from "../e2e/env";
import { assertLoopback, LOAD_BASE_URL } from "./target";

/**
 * Local load run (I-24): many anonymous clients against the local dev stack at once.
 *
 * 1. connect `pairs * 2` clients concurrently (upgrade → `session.ready`);
 * 2. if that fills `LIMITS.maxConnections`, one more client must get `server_busy` / 4429;
 * 3. all join at once and must end up in disjoint pairs (`queue.join` → `match.found`);
 * 4. every client sends `messages` chat messages, one after another (closed loop: send, wait for the
 *    ack), and must receive exactly its partner's messages, in order;
 * 5. every client sends `reactions` POP reactions (closed loop, spaced by `LIMITS.reactionMinIntervalMs`)
 *    and must receive exactly its partner's, in order, each as one `chat.reaction` (REACT-04);
 * 6. everyone disconnects, and a new client must be admitted again.
 *
 * Measured: connect, match, ack round trip and partner delivery latency (percentiles), and every
 * unexpected event or close. Latency on a laptop says little about production; what this run proves is
 * correctness at capacity. Recorded results and their reading: docs/operations.md.
 *
 * Tunables (environment): LOAD_PAIRS (default: fill `maxConnections`), LOAD_MESSAGES (default 8, kept
 * under the per-session message rate so the run measures relay, not rate limiting), LOAD_REACTIONS
 * (default 3, under the per-session reaction rate for the same reason).
 */

const WS_URL = websocketUrl(new URL(LOAD_BASE_URL));
assertLoopback(LOAD_BASE_URL);
assertLoopback(WS_URL.replace(/^ws/, "http"));

const PAIRS = Number(process.env.LOAD_PAIRS ?? Math.floor(LIMITS.maxConnections / 2));
const MESSAGES = Number(process.env.LOAD_MESSAGES ?? 8);
const REACTIONS = Number(process.env.LOAD_REACTIONS ?? 3);
const KINDS = ["good", "heart", "laugh", "celebrate", "pop"] as const;

/** One raw client (Node's built-in WebSocket), with a frame queue and timings. */
class LoadClient {
  readonly events: ServerEvent[] = [];
  readonly unexpected: string[] = [];
  /** When each `chat.message` arrived, by its text. */
  readonly arrivals = new Map<string, number>();
  /** When each `chat.reaction` arrived, in order. */
  readonly reactionArrivals: number[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private waiters: (() => void)[] = [];
  private constructor(readonly ws: WebSocket) {
    this.closed = new Promise((resolve) => {
      ws.addEventListener("close", (event) => {
        resolve({ code: event.code, reason: event.reason });
        this.wake();
      });
    });
    ws.addEventListener("message", (event) => {
      const decoded = decodeServerEvent(String(event.data));
      if (decoded.ok) {
        if (decoded.event.type === "chat.message") {
          this.arrivals.set(decoded.event.text, performance.now());
        }
        if (decoded.event.type === "chat.reaction") this.reactionArrivals.push(performance.now());
        this.events.push(decoded.event);
      } else this.unexpected.push(`invalid frame: ${decoded.code}`);
      this.wake();
    });
  }

  /** Opens a socket with a fresh session cookie, signed as the local server signs it. */
  static async open(): Promise<LoadClient> {
    const { token } = await createSessionToken(E2E_SESSION_SECRET, Date.now(), LIMITS.sessionTtlMs);
    // Node's WebSocket (undici) accepts headers; the DOM typing does not know that option.
    const Ctor = WebSocket as unknown as new (
      url: string,
      init: { headers: Record<string, string> },
    ) => WebSocket;
    return new LoadClient(
      new Ctor(WS_URL, {
        headers: { Origin: LOAD_BASE_URL, Cookie: `${SESSION_COOKIE_NAME}=${token}` },
      }),
    );
  }

  private wake(): void {
    for (const waiter of this.waiters.splice(0)) waiter();
  }

  /** Resolves with the first queued event of `type` (removing it), or fails after `timeoutMs`. */
  async take<T extends ServerEvent["type"]>(
    type: T,
    timeoutMs = 30_000,
  ): Promise<Extract<ServerEvent, { type: T }>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = this.events.findIndex((event) => event.type === type);
      if (index >= 0) {
        return this.events.splice(index, 1)[0] as Extract<ServerEvent, { type: T }>;
      }
      if (this.ws.readyState === WebSocket.CLOSED)
        throw new Error(`closed while waiting for ${type}`);
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}`);
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 100);
      });
    }
  }

  send(frame: unknown): void {
    this.ws.send(JSON.stringify(frame));
  }

  async close(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.close(CloseCode.normal, "done");
    await this.closed;
  }
}

function percentiles(samples: number[]): Record<string, number> {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (p: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  const round = (n: number | undefined) => Math.round((n ?? Number.NaN) * 10) / 10;
  return {
    n: sorted.length,
    p50: round(at(50)),
    p95: round(at(95)),
    p99: round(at(99)),
    max: round(sorted.at(-1)),
  };
}

test("local load: capacity, matching and relay at scale", async () => {
  expect(PAIRS).toBeGreaterThan(0);
  expect(PAIRS * 2).toBeLessThanOrEqual(LIMITS.maxConnections);
  expect(MESSAGES).toBeGreaterThan(0);
  expect(MESSAGES).toBeLessThan(LIMITS.messageRate.count);
  const started = performance.now();

  // 1. Connect everyone at once.
  const connectMs: number[] = [];
  const clients = await Promise.all(
    Array.from({ length: PAIRS * 2 }, async () => {
      const t0 = performance.now();
      const client = await LoadClient.open();
      await client.take("session.ready");
      connectMs.push(performance.now() - t0);
      return client;
    }),
  );

  // 2. At capacity, one more is refused.
  let overCapacity: { code: number; reason: string } | null = null;
  if (PAIRS * 2 === LIMITS.maxConnections) {
    const extra = await LoadClient.open();
    const error = await extra.take("error");
    expect(error).toMatchObject({ code: "server_busy", fatal: true });
    overCapacity = await extra.closed;
    expect(overCapacity.code).toBe(CloseCode.serverBusy);
  }

  // 3. Everyone joins at once; pairs must be disjoint and complete.
  const matchMs: number[] = [];
  const matchIds = await Promise.all(
    clients.map(async (client) => {
      const t0 = performance.now();
      client.send({ v: PROTOCOL_VERSION, type: "queue.join" });
      await client.take("queue.waiting");
      const found = await client.take("match.found");
      matchMs.push(performance.now() - t0);
      return found.matchId;
    }),
  );
  const members = new Map<string, LoadClient[]>();
  matchIds.forEach((matchId, i) => {
    members.set(matchId, [...(members.get(matchId) ?? []), clients[i] as LoadClient]);
  });
  expect(members.size).toBe(PAIRS);
  for (const pair of members.values()) expect(pair).toHaveLength(2);

  // 4. Closed-loop relay in every pair at once.
  const ackMs: number[] = [];
  const deliveryMs: number[] = [];
  const sentAt = new Map<string, number>();
  const text = (matchId: string, side: number, n: number) => `load-${matchId}-${side}-${n}`;
  await Promise.all(
    [...members.entries()].flatMap(([matchId, pair]) =>
      pair.map(async (client, side) => {
        for (let n = 0; n < MESSAGES; n++) {
          const clientMsgId = `m-${side}-${n}`;
          const t0 = performance.now();
          sentAt.set(text(matchId, side, n), t0);
          client.send({
            v: PROTOCOL_VERSION,
            type: "chat.send",
            matchId,
            clientMsgId,
            text: text(matchId, side, n),
          });
          const ack = await client.take("chat.ack");
          expect(ack.clientMsgId).toBe(clientMsgId);
          ackMs.push(performance.now() - t0);
        }
      }),
    ),
  );
  for (const [matchId, pair] of members.entries()) {
    for (const [side, client] of pair.entries()) {
      const other = 1 - side;
      for (let n = 0; n < MESSAGES; n++) {
        const message = await client.take("chat.message");
        expect(message.text).toBe(text(matchId, other, n));
        const arrived = client.arrivals.get(message.text) ?? Number.NaN;
        deliveryMs.push(arrived - (sentAt.get(message.text) ?? Number.NaN));
      }
    }
  }

  // 5. Reactions in every pair at once: one chat.react in, chat.reacted to the sender and one
  // chat.reaction to the partner out, nothing else.
  const reactionAckMs: number[] = [];
  const reactionDeliveryMs: number[] = [];
  const reactedAt = new Map<LoadClient, number[]>();
  await Promise.all(
    [...members.entries()].flatMap(([matchId, pair]) =>
      pair.map(async (client) => {
        const times: number[] = [];
        reactedAt.set(client, times);
        for (let n = 0; n < REACTIONS; n++) {
          if (n > 0)
            await new Promise((resolve) => setTimeout(resolve, LIMITS.reactionMinIntervalMs));
          const clientReactionId = `r-${n}`;
          const t0 = performance.now();
          times.push(t0);
          client.send({
            v: PROTOCOL_VERSION,
            type: "chat.react",
            matchId,
            clientReactionId,
            reaction: KINDS[n % KINDS.length],
          });
          const reacted = await client.take("chat.reacted");
          expect(reacted.clientReactionId).toBe(clientReactionId);
          reactionAckMs.push(performance.now() - t0);
        }
      }),
    ),
  );
  for (const pair of members.values()) {
    for (const [side, client] of pair.entries()) {
      const partner = pair[1 - side] as LoadClient;
      const sent = reactedAt.get(partner) ?? [];
      for (let n = 0; n < REACTIONS; n++) {
        const reaction = await client.take("chat.reaction");
        expect(reaction.reaction).toBe(KINDS[n % KINDS.length]);
        reactionDeliveryMs.push(
          (client.reactionArrivals[n] ?? Number.NaN) - (sent[n] ?? Number.NaN),
        );
      }
    }
  }

  // Nothing else arrived: no errors, no stray messages or reactions.
  const leftovers = clients.flatMap((client) => [
    ...client.unexpected,
    ...client.events.filter((event) => event.type !== "chat.typing").map((event) => event.type),
  ]);
  expect(leftovers).toEqual([]);

  // 6. Disconnect everyone; capacity is released.
  await Promise.all(clients.map((client) => client.close()));
  const again = await LoadClient.open();
  await again.take("session.ready");
  await again.close();

  const summary = {
    run: new Date().toISOString(),
    target: LOAD_BASE_URL,
    machine: {
      platform: platform(),
      arch: arch(),
      cpus: cpus().length,
      memGiB: totalmem() / 2 ** 30,
    },
    node: process.version,
    limits: {
      maxConnections: LIMITS.maxConnections,
      messageRate: LIMITS.messageRate,
      frameRate: LIMITS.frameRate,
      reactionRate: LIMITS.reactionRate,
      reactionMinIntervalMs: LIMITS.reactionMinIntervalMs,
    },
    load: {
      clients: PAIRS * 2,
      pairs: PAIRS,
      messagesPerClient: MESSAGES,
      reactionsPerClient: REACTIONS,
    },
    results: {
      overCapacity,
      connectMs: percentiles(connectMs),
      matchMs: percentiles(matchMs),
      ackRoundTripMs: percentiles(ackMs),
      deliveryMs: percentiles(deliveryMs),
      messagesRelayed: ackMs.length,
      reactionAckMs: percentiles(reactionAckMs),
      reactionDeliveryMs: percentiles(reactionDeliveryMs),
      reactionsRelayed: reactionAckMs.length,
      /** Frames per reaction: 1 in (`chat.react`), 2 out (`chat.reacted`, `chat.reaction`). */
      framesPerReaction: { in: 1, out: 2 },
      unexpected: leftovers.length,
      totalSeconds: Math.round((performance.now() - started) / 100) / 10,
    },
  };
  mkdirSync("test-results/load", { recursive: true });
  writeFileSync("test-results/load/local-load.json", `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary, null, 2));
});
