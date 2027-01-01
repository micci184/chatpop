import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import { CloseCode, PROTOCOL_VERSION } from "../../../src/shared/protocol";
import {
  attachment,
  closeClients,
  connect,
  expectSilent,
  expireSessionNow,
  freshCoordinator,
  JOIN,
  noRequeueCooldown,
  pair,
} from "./harness";

// Chat lifecycle (I-10) over real sockets, on a fresh Coordinator instance per test: every end reason,
// exactly-once `chat.ended`, no message after the end, requeue, replacement, expiry and hibernation.

const SECRET_TEXT = "lifecycle-body-must-never-be-stored";

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
});

const ended = (matchId: string, reason: string) => ({
  v: PROTOCOL_VERSION,
  type: "chat.ended",
  matchId,
  reason,
});

function stale(rejected: string, clientMsgId?: string) {
  return {
    v: PROTOCOL_VERSION,
    type: "error",
    code: "stale_match",
    fatal: false,
    rejected,
    ...(clientMsgId === undefined ? {} : { clientMsgId }),
  };
}

describe("chat.leave", () => {
  it("ends both sides: sender chat.ended{left}, partner chat.ended{partner_left}, both ENDED", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect(await attachment(stub, a)).toMatchObject({
      state: "ENDED",
      matchId: null,
      partnerSessionId: null,
      lastMatchId: matchId,
      lastPartnerSessionId: b.session.sessionId,
    });
    expect(await attachment(stub, b)).toMatchObject({
      state: "ENDED",
      lastMatchId: matchId,
      lastPartnerSessionId: a.session.sessionId,
    });
    await expectSilent(a, b);
  });

  it("delivers no chat.message after chat.ended and rejects later sends and leaves as stale", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    // A message accepted before the leave arrives before chat.ended; everything after is stale.
    b.chat(matchId, "m1", SECRET_TEXT);
    a.leave(matchId);
    b.chat(matchId, "m2", SECRET_TEXT);
    b.leave(matchId);
    a.chat(matchId, "m3", SECRET_TEXT);

    expect((await a.next()).type).toBe("chat.message");
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await a.next()).toEqual(stale("chat.send", "m3"));

    expect((await b.next()).type).toBe("chat.ack");
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect(await b.next()).toEqual(stale("chat.send", "m2"));
    expect(await b.next()).toEqual(stale("chat.leave"));
    await expectSilent(a, b);
  });

  // FAREWELL-01: the client sends its canned goodbye and the leave back to back on one socket.
  it("hands a goodbye sent right before the leave to the partner before chat.ended", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.chat(matchId, "bye", "Thanks for the chat! Bye");
    a.leave(matchId);

    expect(await b.next()).toMatchObject({
      type: "chat.message",
      matchId,
      text: "Thanks for the chat! Bye",
    });
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect((await a.next()).type).toBe("chat.ack");
    expect(await a.next()).toEqual(ended(matchId, "left"));
    await expectSilent(a, b);
  });

  it("still ends the chat when the goodbye is refused", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    // The partner left first: the goodbye is stale, and the leave is too; the side is already ENDED.
    b.leave(matchId);
    expect(await b.next()).toEqual(ended(matchId, "left"));
    expect(await a.next()).toEqual(ended(matchId, "partner_left"));
    a.chat(matchId, "bye", "Thanks for the chat! Bye");
    a.leave(matchId);
    expect(await a.next()).toEqual(stale("chat.send", "bye"));
    expect(await a.next()).toEqual(stale("chat.leave"));
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED" });
    await expectSilent(b);
  });

  it("is stale_match outside MATCHED (IDLE, WAITING) and changes nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const matchId = "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69";
    a.leave(matchId);
    expect(await a.next()).toEqual(stale("chat.leave"));
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");
    a.leave(matchId);
    expect(await a.next()).toEqual(stale("chat.leave"));
    expect((await attachment(stub, a))?.state).toBe("WAITING");
  });
});

describe("disconnects", () => {
  it("close: the partner gets partner_disconnected exactly once, even across a restore", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    await a.close();

    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) => {
      instance.restoreConnections();
    });
    await expectSilent(b);
    b.leave(matchId);
    expect(await b.next()).toEqual(stale("chat.leave"));
  });

  it("error: the partner gets partner_disconnected once; the late close adds nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      await instance.webSocketError(ws, new Error("network failure"));
    });
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    expect(errors).toHaveBeenCalled();

    await a.close();
    await expectSilent(b);
    expect((await attachment(stub, b))?.state).toBe("ENDED");
  });

  it("leave then close: the partner gets partner_left only, never also partner_disconnected", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    await a.close();
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    await expectSilent(b);
    // b keeps its last match for block / report after the leaver disconnected.
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  it("replaced while MATCHED: one partner_disconnected; the old socket's late close adds nothing", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    const a2 = await connect(stub, a.session);
    expect(await a.next()).toMatchObject({ type: "error", code: "session_replaced" });
    expect(await a.closed).toMatchObject({ code: CloseCode.sessionReplaced });
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));

    // The new connection starts IDLE and cannot act on the old match.
    a2.leave(matchId);
    expect(await a2.next()).toEqual(stale("chat.leave"));
    await expectSilent(b);
  });
});

describe("failures while committing a transition", () => {
  it("never leaves a pair half-ended when the leaver's attachment cannot be written", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsA] = state.getWebSockets(a.session.sessionId) as [WebSocket];
      // Only the write that ends the chat fails; the frame's limit counters (I-20) are written fine.
      const write = wsA.serializeAttachment.bind(wsA);
      vi.spyOn(wsA, "serializeAttachment").mockImplementation((value) => {
        if ((value as { state?: string }).state === "ENDED") throw new Error("storage failure");
        write(value);
      });
      await instance.webSocketMessage(
        wsA,
        JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.leave", matchId }),
      );
    });

    // The partner is told once and is ENDED in its attachment; the leaver is closed, not left MATCHED.
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));
    expect(await a.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(a.frames).toEqual([]);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
    expect(JSON.stringify(errors.mock.calls)).toContain("attachment_write_failed");

    // A wake-up after hibernation cannot rebuild the pair.
    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) => {
      instance.restoreConnections();
    });
    await expectSilent(b);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED" });
    b.leave(matchId);
    expect(await b.next()).toEqual(stale("chat.leave"));
  });

  it("ends a just-paired joiner whose attachment cannot be written; its partner is told it left", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    vi.spyOn(console, "error").mockImplementation(() => {});
    a.send(JOIN);
    expect((await a.next()).type).toBe("queue.waiting");

    await runInDurableObject<MatchingCoordinator, unknown>(stub, async (instance, state) => {
      const [wsB] = state.getWebSockets(b.session.sessionId) as [WebSocket];
      // Only the write that pairs b fails; the frame's limit counters (I-20) are written fine.
      const write = wsB.serializeAttachment.bind(wsB);
      vi.spyOn(wsB, "serializeAttachment").mockImplementation((value) => {
        if ((value as { state?: string }).state === "MATCHED") throw new Error("storage failure");
        write(value);
      });
      await instance.webSocketMessage(wsB, JOIN);
    });

    const found = await a.next();
    expect(found.type).toBe("match.found");
    const { matchId } = found as { matchId: string };
    expect(await a.next()).toEqual(ended(matchId, "partner_disconnected"));
    expect(await b.closed).toEqual({ code: CloseCode.internalError, reason: "internal_error" });
    expect(b.frames).toEqual([]);
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });
});

describe("session expiry while MATCHED", () => {
  it("closes the expired side with session_expired / 4401; the partner gets partner_disconnected once", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);

    // The session expires now, as the Coordinator sees it; the alarm handles it (no wait for the clock).
    await expireSessionNow(stub, a);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await a.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "session_expired",
      fatal: true,
    });
    expect(await a.closed).toEqual({ code: CloseCode.sessionInvalid, reason: "session_expired" });
    expect(await b.next()).toEqual(ended(matchId, "partner_disconnected"));
    await expectSilent(b);
    expect(await attachment(stub, b)).toMatchObject({ state: "ENDED", lastMatchId: matchId });
  });

  it("makes an ENDED side re-verify: a queue.join after its session expired is session_expired", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));

    // The session expires now, as the Coordinator sees it; the frame meets it before any alarm
    // (expiry.test.ts forces both orders of that race).
    await expireSessionNow(stub, a);
    a.send(JOIN);
    expect(await a.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "session_expired",
      fatal: true,
    });
    expect(await a.closed).toEqual({ code: CloseCode.sessionInvalid, reason: "session_expired" });
    await expectSilent(b); // b was already ENDED: nothing more to tell it
  });
});

describe("after the end", () => {
  it("never starts a new chat on its own, and requeues on queue.join with a new matchId", async () => {
    const stub = await freshCoordinator(noRequeueCooldown);
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const matchId = await pair(a, b);
    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));

    // A new waiter does not pull the ENDED sides into a chat.
    c.send(JOIN);
    expect((await c.next()).type).toBe("queue.waiting");
    await expectSilent(a, b, c);

    // b searches again and is paired with the waiting c; its last match is forgotten.
    b.send(JOIN);
    expect((await b.next()).type).toBe("queue.waiting");
    const found = await b.next();
    expect(found.type).toBe("match.found");
    const next = (found as { matchId: string }).matchId;
    expect(next).not.toBe(matchId);
    expect(await c.next()).toEqual({
      v: PROTOCOL_VERSION,
      type: "match.found",
      matchId: next,
      partner: {},
    });
    expect(await attachment(stub, b)).toMatchObject({
      state: "MATCHED",
      matchId: next,
      lastMatchId: null,
      lastPartnerSessionId: null,
    });
    // The old match id is dead for the new chat.
    b.chat(matchId, "old", SECRET_TEXT);
    expect(await b.next()).toEqual(stale("chat.send", "old"));
    await expectSilent(c);
  });

  it("keeps ENDED state across a hibernation restore, and a restored pair still ends normally", async () => {
    const stub = freshCoordinator();
    const a = await connect(stub);
    const b = await connect(stub);
    const c = await connect(stub);
    const d = await connect(stub);
    const ab = await pair(a, b);
    const cd = await pair(c, d);
    a.leave(ab);
    expect(await a.next()).toEqual(ended(ab, "left"));
    expect(await b.next()).toEqual(ended(ab, "partner_left"));

    await runInDurableObject<MatchingCoordinator, unknown>(stub, (instance) => {
      instance.restoreConnections();
    });
    await expectSilent(a, b, c, d);
    expect(await attachment(stub, a)).toMatchObject({ state: "ENDED", lastMatchId: ab });

    // The restored c–d pair still relays and ends exactly once.
    d.chat(cd, "m1", "hello");
    expect((await c.next()).type).toBe("chat.message");
    expect((await d.next()).type).toBe("chat.ack");
    await d.close();
    expect(await c.next()).toEqual(ended(cd, "partner_disconnected"));
    await expectSilent(c);
  });

  it("never keeps a message body in attachments or logs", async () => {
    const stub = freshCoordinator();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => logged.push(...args));
    }
    const a = await connect(stub);
    const b = await connect(stub);
    const matchId = await pair(a, b);
    // A distinctive id: a short one like "m1" can occur by chance inside random session ids.
    const clientMsgId = "client-msg-id-never-stored";
    a.chat(matchId, clientMsgId, SECRET_TEXT);
    expect((await b.next()).type).toBe("chat.message");
    expect((await a.next()).type).toBe("chat.ack");
    a.leave(matchId);
    expect(await a.next()).toEqual(ended(matchId, "left"));
    expect(await b.next()).toEqual(ended(matchId, "partner_left"));

    const stored = await runInDurableObject(stub, (_instance, state) =>
      JSON.stringify(state.getWebSockets().map((ws) => ws.deserializeAttachment())),
    );
    expect(stored).not.toContain(SECRET_TEXT);
    expect(stored).not.toContain(clientMsgId);
    expect(JSON.stringify(logged)).not.toContain(SECRET_TEXT);
  });
});
