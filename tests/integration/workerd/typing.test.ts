import { runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import { readAttachment } from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { CloseCode, PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { closeClients, connect, expectSilent, freshCoordinator, JOIN, pair } from "./harness";

// Typing indicator relay (I-11) over real sockets, on a fresh Coordinator instance per test. The pure
// routing and throttle are unit-tested in tests/unit/typing.test.ts; here we check them on the wire.

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
});

function typingFrame(matchId: string, typing = true): string {
  return JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.typing", matchId, typing });
}

const STALE_TYPING = {
  v: PROTOCOL_VERSION,
  type: "error",
  code: "stale_match",
  fatal: false,
  rejected: "chat.typing",
};

const SERVER_MIN_INTERVAL_MS = LIMITS.typingMinIntervalMs - LIMITS.typingIntervalToleranceMs;

describe("typing relay over real sockets", () => {
  it("delivers typing to the partner only, in both directions, with the sender's value", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const d = await connect(stub);
    const idle = await connect(stub);
    const ab = await pair(a, b);
    const cd = await pair(c, d);

    a.send(typingFrame(ab, true));
    expect(await b.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "chat.typing",
      matchId: ab,
      typing: true,
    });
    b.send(typingFrame(ab, false));
    expect(await a.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "chat.typing",
      matchId: ab,
      typing: false,
    });
    c.send(typingFrame(cd, true));
    expect(await d.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "chat.typing",
      matchId: cd,
      typing: true,
    });

    // Naming another pair's match routes nothing there.
    a.send(typingFrame(cd, true));
    expect(await a.next()).toEqual(STALE_TYPING);

    await expectSilent(a, b, c, d, idle);
  });

  it("answers stale_match to senders that are not MATCHED (IDLE, WAITING) and delivers nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const idle = await connect(stub);
    const waiting = await connect(stub);
    waiting.send(JOIN);
    expect((await waiting.next()).type).toBe("queue.waiting");

    idle.send(typingFrame(matchId));
    expect(await idle.next()).toEqual(STALE_TYPING);
    waiting.send(typingFrame(matchId));
    expect(await waiting.next()).toEqual(STALE_TYPING);
    a.send(typingFrame("6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69"));
    expect(await a.next()).toEqual(STALE_TYPING);
    await expectSilent(a, b);
  });

  it("rejects malformed typing events (extra destination field, non-boolean) as invalid_event", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(
      JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.typing", matchId, typing: true, to: "x" }),
    );
    expect(await a.next()).toMatchObject({ code: "invalid_event", rejected: "chat.typing" });
    a.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.typing", matchId, typing: "yes" }));
    expect(await a.next()).toMatchObject({ code: "invalid_event", rejected: "chat.typing" });
    await expectSilent(b);
  });

  it("delivers no typing after chat.ended (leave), on either side", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.leave", matchId }));
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "left" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_left" });

    a.send(typingFrame(matchId));
    expect(await a.next()).toEqual(STALE_TYPING);
    b.send(typingFrame(matchId));
    expect(await b.next()).toEqual(STALE_TYPING);
    await expectSilent(a, b);
  });

  it("delivers no typing after the partner closed", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await b.close();
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    a.send(typingFrame(matchId));
    expect(await a.next()).toEqual(STALE_TYPING);
    await expectSilent(a);
    expect(b.frames).toEqual([]);
  });

  it("drops typing silently for a partner whose socket is closing before its close event runs", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      wsB.close(CloseCode.normal, "closing");
      expect(wsB.readyState).not.toBe(WebSocket.OPEN);
      await instance.webSocketMessage(wsA, typingFrame(matchId));
    });
    await b.closed;
    // No answer to the typing event: the next frame is the end of the chat.
    expect(await a.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    await expectSilent(a);
    expect(b.frames).toEqual([]);
  });

  it("ignores typing from a replaced connection; the partner only sees the chat end", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    const oldA = await runInDurableObject(stub, (_instance, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      return ws;
    });
    const a2 = await connect(stub, a.session);
    expect(await a.next()).toMatchObject({ type: "error", code: "session_replaced" });
    expect(await b.next()).toMatchObject({ type: "chat.ended", reason: "partner_disconnected" });
    // A frame still reaching the old socket is ignored.
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) =>
      instance.webSocketMessage(oldA, typingFrame(matchId)),
    );

    // The new connection starts IDLE: it has no match to type into.
    a2.send(typingFrame(matchId));
    expect(await a2.next()).toEqual(STALE_TYPING);
    await expectSilent(b);
  });

  it("throttles a flood: one typing per interval reaches the partner, excess dropped silently", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    for (let i = 0; i < 30; i++) a.send(typingFrame(matchId, i % 2 === 0));
    // A message right after the flood is still relayed and arrives after the single typing event.
    a.chat(matchId, "after-flood", "hi");
    expect(await b.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "chat.typing",
      matchId,
      typing: true,
    });
    expect(await b.next()).toMatchObject({ type: "chat.message", text: "hi" });
    // The sender gets no error for dropped typing, only the ack.
    expect(await a.next()).toMatchObject({ type: "chat.ack", clientMsgId: "after-flood" });

    // The throttle is per connection: the partner's own typing is not affected.
    b.send(typingFrame(matchId, true));
    expect(await a.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "chat.typing",
      matchId,
      typing: true,
    });

    await expectSilent(a, b);

    // Once the interval has passed, the next typing goes through again. Let it pass without waiting: move
    // the time of a's last forwarded typing (memory only) back by the whole interval.
    await runInDurableObject<MatchingCoordinator, void>(stub, (instance, state) => {
      const { typingForwarded } = instance as unknown as {
        typingForwarded: WeakMap<WebSocket, { at: number }>;
      };
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      const last = typingForwarded.get(ws);
      if (!last) throw new Error("no typing forwarded for a");
      typingForwarded.set(ws, { ...last, at: last.at - SERVER_MIN_INTERVAL_MS });
    });
    a.send(typingFrame(matchId, false));
    expect(await b.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "chat.typing",
      matchId,
      typing: false,
    });
  });

  it("never stores or logs typing state", async () => {
    const stub = freshCoordinator();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => logged.push(...args));
    }
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    // Only the frame counters (I-20 `limits`) may change; nothing about typing is kept.
    const withoutLimits = (ws: WebSocket) => {
      const { limits: _limits, ...rest } = readAttachment(ws) ?? { limits: null };
      return rest;
    };
    const before = await runInDurableObject(stub, (_instance, state) =>
      JSON.stringify(state.getWebSockets().map(withoutLimits)),
    );
    a.send(typingFrame(matchId, true));
    expect((await b.next()).type).toBe("chat.typing");

    const after = await runInDurableObject(stub, async (_instance, state) => ({
      attachments: JSON.stringify(state.getWebSockets().map(withoutLimits)),
      raw: JSON.stringify(state.getWebSockets().map((ws) => ws.deserializeAttachment())),
      stored: [...(await state.storage.list()).keys()],
    }));
    expect(after.attachments).toBe(before);
    expect(after.raw).not.toContain("typing");
    expect(after.stored).toEqual([]);
    expect(JSON.stringify(logged)).not.toContain("typing");
  });
});
