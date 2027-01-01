import { runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { closeClients, connect, freshCoordinator, type Stub } from "./harness";

// QA-01 (#106): what one chat costs the Coordinator, measured locally in workerd (never against a deployed
// environment). Counted per phase: incoming WebSocket messages (each one a Durable Object request),
// alarm writes (set / delete) and storage writes (SQL INSERT / UPDATE / DELETE). The numbers are printed
// as `[QA-01]` and recorded in docs/operations.md §5.

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
});

interface Counts {
  messages: number;
  alarmWrites: number;
  storageWrites: number;
}

/**
 * Counts incoming messages, alarm writes and SQL writes on the Coordinator from now on. Each phase ends once
 * every handler that started has finished (the alarm is re-armed after the replies the test waited for)
 * and, for a disconnect, once the expected close handlers have run: no fixed wait, and no round trip,
 * which would itself be counted.
 */
async function meter(stub: Stub): Promise<(closes?: number) => Promise<Counts>> {
  const counts: Counts = { messages: 0, alarmWrites: 0, storageWrites: 0 };
  const handlers = { started: 0, finished: 0, closes: 0 };
  await runInDurableObject(stub, (instance: MatchingCoordinator, state) => {
    const onMessage = instance.webSocketMessage.bind(instance);
    instance.webSocketMessage = async (ws, message) => {
      counts.messages += 1;
      handlers.started += 1;
      try {
        return await onMessage(ws, message);
      } finally {
        handlers.finished += 1;
      }
    };
    const onClose = instance.webSocketClose.bind(instance);
    instance.webSocketClose = async (ws, code, reason) => {
      handlers.started += 1;
      try {
        return await onClose(ws, code, reason);
      } finally {
        handlers.finished += 1;
        handlers.closes += 1;
      }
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
  let lastCloses = 0;
  return async (closes = 0) => {
    await vi.waitFor(() => {
      expect(handlers.closes - lastCloses).toBe(closes);
      expect(handlers.finished).toBe(handlers.started);
    });
    const delta = {
      messages: counts.messages - last.messages,
      alarmWrites: counts.alarmWrites - last.alarmWrites,
      storageWrites: counts.storageWrites - last.storageWrites,
    };
    last = { ...counts };
    lastCloses = handlers.closes;
    return delta;
  };
}

describe("cost of one chat (QA-01)", () => {
  // TRANS-02: the translation consent rides in the profile; translating never goes through the Coordinator.
  it("adds no storage write for a chat with translation allowed on both sides", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const phase = await meter(stub);
    const profile = { allowTranslation: true } as const;
    a.sendJson({ v: PROTOCOL_VERSION, type: "queue.join", locale: "ja", profile });
    await a.take("queue.waiting");
    b.sendJson({ v: PROTOCOL_VERSION, type: "queue.join", locale: "ja", profile });
    const found = await b.take("match.found");
    await a.take("match.found");
    expect((await phase()).storageWrites).toBe(0);
    for (const [side, client] of [a, b].entries()) {
      client.sendJson({
        v: PROTOCOL_VERSION,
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
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const phase = await meter(stub);
    const rows: Record<string, Counts> = {};

    a.sendJson({ v: PROTOCOL_VERSION, type: "queue.join", locale: "ja" });
    await a.take("queue.waiting");
    b.sendJson({ v: PROTOCOL_VERSION, type: "queue.join", locale: "ja" });
    const found = await b.take("match.found");
    await a.take("match.found");
    const { matchId } = found;
    rows.joinAndMatch = await phase();

    const MESSAGES = 8;
    for (let n = 0; n < MESSAGES; n++) {
      for (const [side, client] of [a, b].entries()) {
        client.sendJson({
          v: PROTOCOL_VERSION,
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
    // Back to back instead of waiting out the interval (reaction.test.ts covers it): only cost is measured.
    await runInDurableObject(stub, (instance: MatchingCoordinator) => {
      instance.rateLimits = { ...instance.rateLimits, reactionMinIntervalMs: 0 };
    });
    for (let n = 0; n < REACTIONS; n++) {
      for (const client of [a, b]) {
        client.sendJson({
          v: PROTOCOL_VERSION,
          type: "chat.react",
          matchId,
          clientReactionId: `r-${n}`,
          reaction: "pop",
        });
        await client.take("chat.reacted");
      }
    }
    rows.reactions = await phase();

    a.sendJson({ v: PROTOCOL_VERSION, type: "chat.leave", matchId });
    await a.take("chat.ended");
    await b.take("chat.ended");
    rows.leave = await phase();

    await a.close();
    await b.close();
    rows.disconnect = await phase(2);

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
