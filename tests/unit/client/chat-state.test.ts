import { describe, expect, it } from "vitest";
import {
  type ChatState,
  chatReducer,
  createChatState,
  MAX_HISTORY,
  type OwnChatMessage,
} from "../../../src/client/features/chat/chatState";
import { checkDraft, normalizeDraft } from "../../../src/client/features/chat/draft";
import { LIMITS } from "../../../src/config/limits";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";

const MATCH = "0b7c1f3e-2a4d-4c6e-8f10-123456789abc";
const OTHER_MATCH = "1b7c1f3e-2a4d-4c6e-8f10-123456789abc";

function own(state: ChatState, index = 0): OwnChatMessage {
  const m = state.messages.filter((x) => x.author === "own")[index];
  if (m?.author !== "own") throw new Error("no own message");
  return m;
}

function sent(text = "hi", clientMsgId = "a1"): ChatState {
  return chatReducer(createChatState(MATCH), { type: "send", clientMsgId, text });
}

describe("chatReducer", () => {
  it("marks a message sending until chat.ack, then sent with the server time", () => {
    let state = sent();
    expect(own(state).status).toBe("sending");
    state = chatReducer(state, {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "chat.ack",
        matchId: MATCH,
        clientMsgId: "a1",
        sentAt: 42,
      },
    });
    expect(own(state)).toMatchObject({ status: "sent", sentAt: 42 });
  });

  it("ignores events for another match", () => {
    const state = sent();
    const next = chatReducer(state, {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "chat.ack",
        matchId: OTHER_MATCH,
        clientMsgId: "a1",
        sentAt: 1,
      },
    });
    expect(next).toBe(state);
    const message = chatReducer(state, {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "chat.message",
        matchId: OTHER_MATCH,
        text: "x",
        sentAt: 1,
      },
    });
    expect(message.messages).toHaveLength(1);
  });

  it("maps send errors to failures and only allows retry where it can help", () => {
    const fail = (code: "rate_limited" | "stale_match" | "message_invalid" | "internal_error") =>
      own(
        chatReducer(sent(), {
          type: "server",
          now: 1_000,
          event:
            code === "rate_limited"
              ? {
                  v: PROTOCOL_VERSION,
                  type: "error",
                  code,
                  fatal: false,
                  rejected: "chat.send",
                  clientMsgId: "a1",
                  retryAfterMs: 3_000,
                }
              : {
                  v: PROTOCOL_VERSION,
                  type: "error",
                  code,
                  fatal: false,
                  rejected: "chat.send",
                  clientMsgId: "a1",
                },
        }),
      );
    expect(fail("rate_limited")).toMatchObject({
      status: "failed",
      failure: "rate_limited",
      canRetry: false,
      retryAt: 4_000,
    });
    expect(fail("stale_match")).toMatchObject({ failure: "ended", canRetry: false });
    expect(fail("message_invalid")).toMatchObject({ failure: "invalid", canRetry: false });
    expect(fail("internal_error")).toMatchObject({ failure: "error", canRetry: true });
  });

  it("retries a failed message under the same id at the end of the list", () => {
    let state = chatReducer(sent("first", "a1"), {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "error",
        code: "internal_error",
        fatal: false,
        clientMsgId: "a1",
      },
    });
    state = chatReducer(state, {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "chat.message",
        matchId: MATCH,
        text: "partner",
        sentAt: 2,
      },
    });
    state = chatReducer(state, { type: "retry", key: "a1" });
    expect(state.messages.map((m) => m.text)).toEqual(["partner", "first"]);
    expect(own(state)).toEqual({
      author: "own",
      key: "a1",
      clientMsgId: "a1",
      text: "first",
      status: "sending",
    });
    const acked = chatReducer(state, {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "chat.ack",
        matchId: MATCH,
        clientMsgId: "a1",
        sentAt: 3,
      },
    });
    expect(own(acked).status).toBe("sent");
  });

  it("refuses to retry a rate-limited message before retry_ready", () => {
    let state = chatReducer(sent(), {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "error",
        code: "rate_limited",
        fatal: false,
        clientMsgId: "a1",
        retryAfterMs: 10,
      },
    });
    expect(chatReducer(state, { type: "retry", key: "a1" })).toBe(state);
    state = chatReducer(state, { type: "retry_ready", key: "a1" });
    expect(own(state).canRetry).toBe(true);
  });

  it("expires partner typing only for the latest typing: true", () => {
    const typing = (s: ChatState, value: boolean) =>
      chatReducer(s, {
        type: "server",
        now: 0,
        event: { v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: value },
      });
    let state = typing(createChatState(MATCH), true);
    const firstSeq = state.partnerTypingSeq;
    state = typing(state, true);
    expect(chatReducer(state, { type: "typing_expired", seq: firstSeq }).partnerTyping).toBe(true);
    expect(
      chatReducer(state, { type: "typing_expired", seq: state.partnerTypingSeq }).partnerTyping,
    ).toBe(false);
    expect(typing(state, false).partnerTyping).toBe(false);
    // A message ends the typing burst.
    const afterMessage = chatReducer(state, {
      type: "server",
      now: 0,
      event: { v: PROTOCOL_VERSION, type: "chat.message", matchId: MATCH, text: "hey", sentAt: 1 },
    });
    expect(afterMessage.partnerTyping).toBe(false);
  });

  it("clears partner typing on chat.ended and ignores typing for another match", () => {
    const typingOn = chatReducer(createChatState(MATCH), {
      type: "server",
      now: 0,
      event: { v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: true },
    });
    expect(typingOn.partnerTyping).toBe(true);
    const ended = chatReducer(typingOn, {
      type: "server",
      now: 0,
      event: { v: PROTOCOL_VERSION, type: "chat.ended", matchId: MATCH, reason: "partner_left" },
    });
    expect(ended.partnerTyping).toBe(false);
    expect(ended.messages).toBe(typingOn.messages);

    const foreign = {
      v: PROTOCOL_VERSION,
      type: "chat.typing",
      matchId: OTHER_MATCH,
      typing: true,
    } as const;
    const fresh = createChatState(MATCH);
    expect(chatReducer(fresh, { type: "server", now: 0, event: foreign })).toBe(fresh);
    const otherEnd = {
      v: PROTOCOL_VERSION,
      type: "chat.ended",
      matchId: OTHER_MATCH,
      reason: "left",
    } as const;
    expect(chatReducer(typingOn, { type: "server", now: 0, event: otherEnd })).toBe(typingOn);
  });

  it("clears partner typing when the connection drops", () => {
    const typingOn = chatReducer(createChatState(MATCH), {
      type: "server",
      now: 0,
      event: { v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: true },
    });
    expect(chatReducer(typingOn, { type: "disconnected" }).partnerTyping).toBe(false);
  });

  it("fails unacknowledged messages without retry when the connection drops", () => {
    let state = chatReducer(sent("acked", "a1"), {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "chat.ack",
        matchId: MATCH,
        clientMsgId: "a1",
        sentAt: 1,
      },
    });
    state = chatReducer(state, { type: "send", clientMsgId: "a2", text: "pending" });
    state = chatReducer(state, { type: "disconnected" });
    expect(own(state, 0).status).toBe("sent");
    expect(own(state, 1)).toMatchObject({
      status: "failed",
      failure: "disconnected",
      canRetry: false,
    });
    // The chat is over: retry is refused.
    expect(chatReducer(state, { type: "retry", key: "a2" })).toBe(state);
  });

  it("keeps unchanged messages by identity and caps the history", () => {
    let state = sent("first", "a1");
    const first = state.messages[0];
    state = chatReducer(state, { type: "send", clientMsgId: "a2", text: "second" });
    state = chatReducer(state, {
      type: "server",
      now: 0,
      event: {
        v: PROTOCOL_VERSION,
        type: "chat.ack",
        matchId: MATCH,
        clientMsgId: "a2",
        sentAt: 1,
      },
    });
    expect(state.messages[0]).toBe(first);

    for (let i = 0; i < MAX_HISTORY; i++) {
      state = chatReducer(state, {
        type: "server",
        now: 0,
        event: {
          v: PROTOCOL_VERSION,
          type: "chat.message",
          matchId: MATCH,
          text: `m${i}`,
          sentAt: i,
        },
      });
    }
    expect(state.messages).toHaveLength(MAX_HISTORY);
    expect(state.messages[0]?.text).toBe("m0");
    expect(state.messages.at(-1)?.text).toBe(`m${MAX_HISTORY - 1}`);
  });
});

describe("draft checks (shared text rules)", () => {
  it("normalizes CRLF / CR to LF and trims the edges", () => {
    expect(normalizeDraft("  a\r\nb\rc \n")).toBe("a\nb\nc");
  });

  it("counts code points, not UTF-16 units", () => {
    expect(checkDraft("😀".repeat(LIMITS.messageMaxCodePoints)).sendable).toBe(true);
    const over = checkDraft("😀".repeat(LIMITS.messageMaxCodePoints + 1));
    expect(over).toMatchObject({ sendable: false, length: LIMITS.messageMaxCodePoints + 1 });
    expect(over.error).toContain(`${LIMITS.messageMaxCodePoints}文字以内`);
  });

  it("rejects too many line breaks, forbidden and invisible-only text", () => {
    expect(checkDraft(`${"a\n".repeat(LIMITS.messageMaxLineBreaks)}a`).sendable).toBe(true);
    expect(checkDraft(`${"a\n".repeat(LIMITS.messageMaxLineBreaks + 1)}a`).error).toContain("改行");
    expect(checkDraft("abc\u202Edef").error).toContain("送信できない文字");
    expect(checkDraft("\u200B\u200B").error).toContain("表示される文字");
  });

  it("treats a blank draft as not sendable without an error", () => {
    expect(checkDraft("  \n ")).toMatchObject({ sendable: false, error: null });
  });
});
