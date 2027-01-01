import { describe, expect, it } from "vitest";
import { LIMITS } from "../../src/config/limits";
import {
  CloseCode,
  decodeClientEvent,
  decodeServerEvent,
  encodeEvent,
  FATAL_ERROR_CLOSE_CODES,
  isFatalErrorCode,
  PING_FRAME,
  PONG_FRAME,
  PROTOCOL_VERSION,
  utf8ByteLength,
  WEBSOCKET_QUERY,
  websocketUrl,
} from "../../src/shared/protocol";
import {
  CLIENT_EVENT_TYPES,
  ClientEventSchema,
  CreateSessionRequestSchema,
  codePointLength,
  findTextProblem,
  HttpErrorBodySchema,
  MatchIdSchema,
  MessageTextSchema,
  ProtocolErrorCodeSchema,
  SERVER_EVENT_TYPES,
  ServerEventSchema,
  SessionInfoResponseSchema,
} from "../../src/shared/schemas";
import type { ClientEvent, ServerEvent } from "../../src/shared/types";

const MATCH_ID = "0b6f1a7e-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
const v = PROTOCOL_VERSION;

const frame = (value: unknown) => JSON.stringify(value);

const validClientEvents: ClientEvent[] = [
  { v, type: "ping" },
  { v, type: "queue.join" },
  { v, type: "queue.join", passport: { collect: true, shareCountry: false } },
  { v, type: "queue.join", passport: {} },
  { v, type: "queue.cancel" },
  { v, type: "chat.send", matchId: MATCH_ID, clientMsgId: "m-1", text: "hello 👋 こんにちは" },
  { v, type: "chat.typing", matchId: MATCH_ID, typing: true },
  { v, type: "chat.leave", matchId: MATCH_ID },
  { v, type: "chat.block", matchId: MATCH_ID },
  { v, type: "chat.report", matchId: MATCH_ID, reason: "harassment" },
  { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r-1", reaction: "good" },
  { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r-2", reaction: "heart" },
  { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r-3", reaction: "laugh" },
  { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r-4", reaction: "celebrate" },
  { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r-5", reaction: "pop" },
];

const validServerEvents: ServerEvent[] = [
  { v, type: "pong" },
  { v, type: "session.ready", sessionExpiresAt: 1_800_000_000_000 },
  { v, type: "queue.waiting", expiresAt: 1_800_000_000_000 },
  { v, type: "queue.left", reason: "expired" },
  { v, type: "queue.left", reason: "cancelled" },
  { v, type: "match.found", matchId: MATCH_ID, partner: {} },
  { v, type: "chat.message", matchId: MATCH_ID, text: "hi", sentAt: 1 },
  { v, type: "chat.ack", matchId: MATCH_ID, clientMsgId: "m-1", sentAt: 1 },
  { v, type: "chat.typing", matchId: MATCH_ID, typing: false },
  { v, type: "chat.ended", matchId: MATCH_ID, reason: "partner_disconnected" },
  { v, type: "chat.blocked", matchId: MATCH_ID },
  { v, type: "chat.reported", matchId: MATCH_ID },
  {
    v,
    type: "chat.reacted",
    matchId: MATCH_ID,
    clientReactionId: "r-1",
    reaction: "pop",
    sentAt: 1,
  },
  {
    v,
    type: "chat.reaction",
    matchId: MATCH_ID,
    reactionId: "0b6f1a7e-2c3d-4e5f-8a9b-0c1d2e3f4a5b",
    reaction: "heart",
    sentAt: 1,
  },
  {
    v,
    type: "passport.stamp",
    matchId: MATCH_ID,
    stamp: `p1.JP.1765000000000.${"A".repeat(43)}`,
  },
  {
    v,
    type: "error",
    code: "rate_limited",
    fatal: false,
    rejected: "chat.send",
    clientMsgId: "m-1",
    retryAfterMs: 2500,
  },
  { v, type: "error", code: "service_unavailable", fatal: true },
  { v, type: "error", code: "server_busy", fatal: true, retryAfterMs: 5000 },
  {
    v,
    type: "error",
    code: "closed",
    fatal: false,
    rejected: "queue.join",
    retryAfterMs: 7_200_000,
  },
  {
    v,
    type: "error",
    code: "stale_match",
    fatal: false,
    rejected: "chat.send",
    clientMsgId: "m-2",
  },
  {
    v,
    type: "error",
    code: "rate_limited",
    fatal: false,
    rejected: "chat.react",
    clientReactionId: "r-1",
    retryAfterMs: 500,
  },
];

describe("client events: valid", () => {
  it.each(validClientEvents)("accepts $type", (event) => {
    expect(decodeClientEvent(encodeEvent(event))).toEqual({ ok: true, event });
  });

  it("covers every client event type", () => {
    expect(new Set(validClientEvents.map((e) => e.type))).toEqual(new Set(CLIENT_EVENT_TYPES));
  });

  it("accepts a message of exactly the maximum length in code points", () => {
    const text = "😀".repeat(LIMITS.messageMaxCodePoints); // 2 UTF-16 units each
    expect(codePointLength(text)).toBe(LIMITS.messageMaxCodePoints);
    const result = decodeClientEvent(
      frame({ v, type: "chat.send", matchId: MATCH_ID, clientMsgId: "a", text }),
    );
    expect(result.ok).toBe(true);
  });

  it("accepts newlines, tabs, RTL marks, ZWJ emoji sequences", () => {
    for (const text of ["line1\nline2", "a\tb", "שלום\u200F!", "👩\u200D💻", "مرحبا\u061C"]) {
      expect(MessageTextSchema.safeParse(text).success, JSON.stringify(text)).toBe(true);
    }
  });

  it("accepts the heartbeat frame byte-for-byte", () => {
    expect(PING_FRAME).toBe(`{"v":${PROTOCOL_VERSION},"type":"ping"}`);
    expect(PONG_FRAME).toBe(`{"v":${PROTOCOL_VERSION},"type":"pong"}`);
    expect(decodeClientEvent(PING_FRAME)).toEqual({ ok: true, event: { v, type: "ping" } });
    expect(decodeServerEvent(PONG_FRAME)).toEqual({ ok: true, event: { v, type: "pong" } });
  });
});

describe("client events: invalid", () => {
  it("rejects binary frames", () => {
    expect(decodeClientEvent(new ArrayBuffer(4))).toEqual({ ok: false, code: "invalid_frame" });
  });

  it.each(["", "not json", "null", "[]", "42", '"queue.join"', "{"])(
    "rejects non-object frame %j",
    (raw) => {
      expect(decodeClientEvent(raw)).toEqual({ ok: false, code: "invalid_frame" });
    },
  );

  it("rejects frames over the byte limit, counting UTF-8 bytes", () => {
    const pad = "あ".repeat(Math.ceil(LIMITS.frameMaxBytes / 3)); // under the limit in UTF-16 units, over in bytes
    const raw = frame({ v, type: "queue.join", pad });
    expect(raw.length).toBeLessThan(LIMITS.frameMaxBytes);
    expect(utf8ByteLength(raw)).toBeGreaterThan(LIMITS.frameMaxBytes);
    expect(decodeClientEvent(raw)).toEqual({ ok: false, code: "frame_too_large" });
    expect(decodeClientEvent(" ".repeat(LIMITS.frameMaxBytes + 1))).toEqual({
      ok: false,
      code: "frame_too_large",
    });
  });

  it.each([
    // Every earlier version, the next one, and values that are no version at all.
    ...Array.from({ length: v }, (_, i) => i),
    v + 1,
    1.5,
    -1,
  ])("rejects other numeric protocol version %j as unsupported", (version) => {
    expect(decodeClientEvent(frame({ v: version, type: "queue.join" }))).toEqual({
      ok: false,
      code: "unsupported_version",
    });
  });

  it.each(["1", null, true, {}])(
    "treats non-numeric version %j as a malformed event, not a version mismatch",
    (version) => {
      expect(decodeClientEvent(frame({ v: version, type: "queue.join" }))).toMatchObject({
        ok: false,
        code: "invalid_event",
      });
      expect(decodeClientEvent(frame({ type: "queue.join" }))).toMatchObject({
        ok: false,
        code: "invalid_event",
      });
    },
  );

  it.each(["queue.waiting", "match.found", "chat.message", "error", "admin.stop", "", 7])(
    "rejects unknown or server-only event type %j",
    (type) => {
      expect(decodeClientEvent(frame({ v, type }))).toEqual({ ok: false, code: "unknown_event" });
    },
  );

  it.each([
    { v, type: "queue.join", to: "someone-else" },
    // A client never names a country: the only Passport input is the two flags.
    { v, type: "queue.join", passport: { collect: true, country: "JP" } },
    { v, type: "chat.leave", matchId: MATCH_ID, partnerId: "x" },
    { v, type: "chat.send", matchId: MATCH_ID, clientMsgId: "a", text: "hi", html: "<b>hi</b>" },
  ])("rejects extra fields: $type", (event) => {
    expect(decodeClientEvent(frame(event))).toMatchObject({
      ok: false,
      code: "invalid_event",
      rejected: event.type,
    });
  });

  it.each([
    { v, type: "queue.join", passport: { collect: "yes" } },
    { v, type: "queue.join", passport: true },
    { v, type: "chat.send", clientMsgId: "a", text: "hi" },
    { v, type: "chat.typing", matchId: MATCH_ID, typing: "yes" },
    { v, type: "chat.report", matchId: MATCH_ID },
    { v, type: "chat.report", matchId: MATCH_ID, reason: "dislike" },
    { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r" },
    { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r", reaction: "like" },
    { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r", reaction: "GOOD" },
    { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r", reaction: "👍" },
    {
      v,
      type: "chat.react",
      matchId: MATCH_ID,
      clientReactionId: "r",
      reaction: "<svg onload=alert(1)>",
    },
    {
      v,
      type: "chat.react",
      matchId: MATCH_ID,
      clientReactionId: "r",
      reaction: "https://example.com/x.png",
    },
    { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "a b", reaction: "pop" },
    { v, type: "chat.react", clientReactionId: "r", reaction: "pop" },
    { v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r", reaction: "pop", to: "x" },
  ])("rejects missing or mistyped fields: $type", (event) => {
    expect(decodeClientEvent(frame(event))).toMatchObject({ ok: false, code: "invalid_event" });
  });

  it.each([
    "",
    "0B6F1A7E-2C3D-4E5F-8A9B-0C1D2E3F4A5B", // uppercase
    "0b6f1a7e-2c3d-1e5f-8a9b-0c1d2e3f4a5b", // not v4
    "0b6f1a7e2c3d4e5f8a9b0c1d2e3f4a5b",
    "../0b6f1a7e-2c3d-4e5f-8a9b-0c1d2e3f4a5b",
  ])("rejects bad match id %j", (matchId) => {
    expect(MatchIdSchema.safeParse(matchId).success).toBe(false);
    expect(decodeClientEvent(frame({ v, type: "chat.leave", matchId }))).toMatchObject({
      ok: false,
      code: "invalid_event",
      rejected: "chat.leave",
    });
  });

  it.each(["", "a".repeat(37), "has space", "x/y", "ä"])(
    "rejects bad clientMsgId %j",
    (clientMsgId) => {
      const result = decodeClientEvent(
        frame({ v, type: "chat.send", matchId: MATCH_ID, clientMsgId, text: "hi" }),
      );
      expect(result).toMatchObject({ ok: false, code: "invalid_event", rejected: "chat.send" });
      expect(result).not.toHaveProperty("clientMsgId");
    },
  );
});

describe("reaction rejections", () => {
  it("echoes a well-formed clientReactionId of an invalid chat.react, and only that", () => {
    expect(
      decodeClientEvent(
        frame({ v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "r-7", reaction: "x" }),
      ),
    ).toEqual({
      ok: false,
      code: "invalid_event",
      rejected: "chat.react",
      clientReactionId: "r-7",
    });
    const bad = decodeClientEvent(
      frame({ v, type: "chat.react", matchId: MATCH_ID, clientReactionId: "a b", reaction: "x" }),
    );
    expect(bad).not.toHaveProperty("clientReactionId");
    const other = decodeClientEvent(
      frame({ v, type: "chat.typing", matchId: MATCH_ID, clientReactionId: "r-7" }),
    );
    expect(other).not.toHaveProperty("clientReactionId");
  });
});

describe("message text", () => {
  it.each([
    ["chat.send without text", { v, type: "chat.send", matchId: MATCH_ID, clientMsgId: "m-9" }],
    [
      "chat.send with numeric text",
      { v, type: "chat.send", matchId: MATCH_ID, clientMsgId: "m-9", text: 42 },
    ],
  ])("reports %s as invalid_event, not message_invalid", (_name, event) => {
    expect(decodeClientEvent(frame(event))).toEqual({
      ok: false,
      code: "invalid_event",
      rejected: "chat.send",
      clientMsgId: "m-9",
    });
  });

  it.each([
    ["ZWSP", "\u200B"],
    ["word joiner", "\u2060\u2060"],
    ["function application", "\u2061"],
    ["soft hyphen", "\u00AD"],
    ["Hangul filler", "\u3164"],
    ["halfwidth Hangul filler", "\uFFA0"],
    ["braille blank", "\u2800"],
    ["variation selector", "\uFE0F"],
    ["lone combining mark", "\u0301"],
    ["Mongolian vowel separator", "\u180E"],
    ["mixed invisibles and spaces", " \u200B\n\u3164\u00AD "],
  ])("rejects invisible-only text: %s", (_name, text) => {
    expect(findTextProblem(text)).toBe("empty");
    expect(
      decodeClientEvent(frame({ v, type: "chat.send", matchId: MATCH_ID, clientMsgId: "m", text })),
    ).toMatchObject({
      ok: false,
      code: "message_invalid",
    });
  });

  it.each([
    ["deprecated format char", "a\u206Ab"],
    ["deprecated format char (end)", "a\u206Fb"],
    ["noncharacter U+FDD0", "a\uFDD0b"],
    ["noncharacter U+FDEF", "a\uFDEFb"],
    ["noncharacter U+1FFFE", "a\u{1FFFE}b"],
    ["noncharacter U+10FFFF", "a\u{10FFFF}b"],
    ["hidden ASCII in tag characters", "hi\u{E0068}\u{E0069}"],
    ["language tag", "\u{E0001}hi"],
    ["unterminated emoji tag sequence", "\u{1F3F4}\u{E0067}\u{E0062}"],
  ])("rejects %s", (_name, text) => {
    expect(findTextProblem(text)).toBe("forbidden_char");
  });

  it.each([
    [
      "subdivision flag (emoji tag sequence)",
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
    ],
    ["combining mark on a base letter", "e\u0301"],
    ["soft hyphen inside a word", "co\u00ADop"],
    ["emoji with variation selector", "\u2764\uFE0F"],
    ["Hangul text", "\uD55C\uAE00"],
  ])("accepts %s", (_name, text) => {
    expect(findTextProblem(text)).toBeNull();
    expect(MessageTextSchema.safeParse(text).success).toBe(true);
  });

  it("caps line breaks", () => {
    const max = LIMITS.messageMaxLineBreaks;
    expect(findTextProblem(`a${"\n".repeat(max)}b`)).toBeNull();
    expect(findTextProblem(`a${"\n".repeat(max + 1)}b`)).toBe("too_many_lines");
    expect(findTextProblem(`${"\n".repeat(LIMITS.messageMaxCodePoints - 1)}a`)).toBe(
      "too_many_lines",
    );
  });

  const send = (text: string) =>
    frame({ v, type: "chat.send", matchId: MATCH_ID, clientMsgId: "m-9", text });

  it("rejects text over the code point limit and echoes clientMsgId", () => {
    expect(decodeClientEvent(send("a".repeat(LIMITS.messageMaxCodePoints + 1)))).toEqual({
      ok: false,
      code: "message_invalid",
      rejected: "chat.send",
      clientMsgId: "m-9",
    });
    expect(decodeClientEvent(send("😀".repeat(LIMITS.messageMaxCodePoints + 1)))).toMatchObject({
      code: "message_invalid",
    });
  });

  it.each(["", " ", "\n\n", "\u3000"])("rejects empty or whitespace-only text %j", (text) => {
    expect(decodeClientEvent(send(text))).toMatchObject({ ok: false, code: "message_invalid" });
  });

  it.each([
    ["NUL", "a\u0000b"],
    ["CR", "a\r\nb"],
    ["ESC", "\u001b[31mred"],
    ["DEL", "a\u007f"],
    ["C1 NEL", "a\u0085b"],
    ["LINE SEPARATOR", "a\u2028b"],
    ["PARAGRAPH SEPARATOR", "a\u2029b"],
    ["LRE", "a\u202Ab"],
    ["RLE", "a\u202Bb"],
    ["PDF", "a\u202Cb"],
    ["LRO", "a\u202Db"],
    ["RLO", "evil\u202Etxt.exe"],
    ["LRI", "a\u2066b"],
    ["RLI", "a\u2067b"],
    ["FSI", "a\u2068b"],
    ["PDI", "a\u2069b"],
    ["BOM", "\uFEFFhi"],
    ["interlinear annotation", "a\uFFF9b"],
    ["noncharacter", "a\uFFFFb"],
    ["lone high surrogate", "a\uD800b"],
    ["lone low surrogate", "a\uDC00b"],
  ])("rejects %s", (_name, text) => {
    expect(MessageTextSchema.safeParse(text).success).toBe(false);
    expect(decodeClientEvent(send(text))).toMatchObject({ ok: false, code: "message_invalid" });
  });

  it("applies the same text rules to server chat.message", () => {
    const event = { v, type: "chat.message", matchId: MATCH_ID, text: "a\u202Eb", sentAt: 1 };
    expect(ServerEventSchema.safeParse(event).success).toBe(false);
  });
});

describe("server events", () => {
  it.each(validServerEvents)("accepts $type", (event) => {
    expect(decodeServerEvent(encodeEvent(event))).toEqual({ ok: true, event });
  });

  it("covers every server event type", () => {
    expect(new Set(validServerEvents.map((e) => e.type))).toEqual(new Set(SERVER_EVENT_TYPES));
  });

  it("refuses the removed timed-chat fields (v7: endsAt, serverNow, reason expired) in v8 and as v7", () => {
    const found = { v, type: "match.found", matchId: MATCH_ID, partner: {} };
    expect(decodeServerEvent(frame(found)).ok).toBe(true);
    for (const extra of [{ endsAt: 1 }, { serverNow: 1 }, { endsAt: 1, serverNow: 1 }]) {
      expect(decodeServerEvent(frame({ ...found, ...extra })).ok).toBe(false);
      expect(decodeServerEvent(frame({ ...found, ...extra, v: 7 }))).toEqual({
        ok: false,
        code: "unsupported_version",
      });
    }
    expect(
      decodeServerEvent(frame({ v, type: "chat.ended", matchId: MATCH_ID, reason: "expired" })).ok,
    ).toBe(false);
  });

  it("rejects unknown, extra-field, wrong-version and bad-payload events", () => {
    expect(decodeServerEvent(frame({ v, type: "chat.send" }))).toEqual({
      ok: false,
      code: "unknown_event",
    });
    expect(decodeServerEvent(frame({ v: v + 1, type: "pong" }))).toEqual({
      ok: false,
      code: "unsupported_version",
    });
    // A frame of the previous version (before the profile fields) is refused, not half-understood.
    expect(decodeServerEvent(frame({ v: 2, type: "match.found", matchId: MATCH_ID }))).toEqual({
      ok: false,
      code: "unsupported_version",
    });
    expect(
      decodeServerEvent(frame({ v, type: "match.found", matchId: MATCH_ID, partner: "x" })),
    ).toEqual({
      ok: false,
      code: "invalid_event",
    });
    expect(decodeServerEvent(frame({ v, type: "queue.waiting", expiresAt: -1 }))).toEqual({
      ok: false,
      code: "invalid_event",
    });
    expect(decodeServerEvent(frame({ v, type: "queue.waiting", expiresAt: 1.5 }))).toEqual({
      ok: false,
      code: "invalid_event",
    });
    expect(decodeServerEvent(frame({ v, type: "error", code: "teapot", fatal: false }))).toEqual({
      ok: false,
      code: "invalid_event",
    });
    expect(
      decodeServerEvent(
        frame({ v, type: "chat.ended", matchId: MATCH_ID, reason: "partner_blocked" }),
      ),
    ).toEqual({
      ok: false,
      code: "invalid_event",
    });
    expect(decodeServerEvent(new ArrayBuffer(1))).toEqual({ ok: false, code: "invalid_frame" });
  });

  it.each([
    ["fatal code marked non-fatal", { code: "session_expired", fatal: false }],
    ["non-fatal code marked fatal", { code: "invalid_state", fatal: true }],
    ["rate_limited without retryAfterMs", { code: "rate_limited", fatal: false }],
    ["server_busy without retryAfterMs", { code: "server_busy", fatal: true }],
    ["closed without retryAfterMs", { code: "closed", fatal: false, rejected: "queue.join" }],
    ["closed marked fatal", { code: "closed", fatal: true, retryAfterMs: 1 }],
    [
      "clientReactionId for another event",
      { code: "stale_match", fatal: false, rejected: "chat.send", clientReactionId: "r-1" },
    ],
    [
      "clientReactionId without rejected",
      { code: "stale_match", fatal: false, clientReactionId: "r" },
    ],
    [
      "retryAfterMs on a code that does not retry",
      { code: "invalid_event", fatal: false, retryAfterMs: 1 },
    ],
  ])("rejects inconsistent error event: %s", (_name, fields) => {
    expect(decodeServerEvent(frame({ v, type: "error", ...fields }))).toEqual({
      ok: false,
      code: "invalid_event",
    });
  });

  it("client and server unions do not accept each other's directional events", () => {
    expect(ClientEventSchema.safeParse({ v, type: "pong" }).success).toBe(false);
    expect(ServerEventSchema.safeParse({ v, type: "ping" }).success).toBe(false);
  });
});

describe("error codes and close codes", () => {
  it("maps exactly the fatal codes to application close codes", () => {
    const fatal = ProtocolErrorCodeSchema.options.filter(isFatalErrorCode);
    expect(fatal.sort()).toEqual(Object.keys(FATAL_ERROR_CLOSE_CODES).sort());
    for (const code of Object.values(FATAL_ERROR_CLOSE_CODES)) {
      expect(code).toBeGreaterThanOrEqual(4000);
      expect(code).toBeLessThan(5000);
    }
    expect(isFatalErrorCode("rate_limited")).toBe(false);
    expect(FATAL_ERROR_CLOSE_CODES.session_replaced).toBe(CloseCode.sessionReplaced);
    expect(FATAL_ERROR_CLOSE_CODES.session_invalid).toBe(CloseCode.sessionInvalid);
    expect(FATAL_ERROR_CLOSE_CODES.policy_violation).toBe(CloseCode.policyViolation);
    expect(Object.values(FATAL_ERROR_CLOSE_CODES)).not.toContain(CloseCode.internalError);
  });
});

describe("HTTP schemas", () => {
  it("validates the session creation request", () => {
    expect(
      CreateSessionRequestSchema.safeParse({ turnstileToken: "XXXX.DUMMY.TOKEN" }).success,
    ).toBe(true);
    expect(CreateSessionRequestSchema.safeParse({ turnstileToken: "" }).success).toBe(false);
    expect(
      CreateSessionRequestSchema.safeParse({
        turnstileToken: "x".repeat(LIMITS.turnstileTokenMaxLength + 1),
      }).success,
    ).toBe(false);
    expect(
      CreateSessionRequestSchema.safeParse({ turnstileToken: "t", sessionId: "x" }).success,
    ).toBe(false);
  });

  it("validates session info and error bodies", () => {
    expect(SessionInfoResponseSchema.safeParse({ v, sessionExpiresAt: 1 }).success).toBe(true);
    expect(
      SessionInfoResponseSchema.safeParse({ v, sessionExpiresAt: 1, token: "x" }).success,
    ).toBe(false);
    expect(HttpErrorBodySchema.safeParse({ error: "not_found" }).success).toBe(true);
    expect(HttpErrorBodySchema.safeParse({ error: "not_found", stack: "..." }).success).toBe(false);
  });
});

describe("websocketUrl", () => {
  it("builds the one upgrade URL the server accepts, on the page's own host", () => {
    expect(WEBSOCKET_QUERY).toBe(`?v=${PROTOCOL_VERSION}`);
    expect(websocketUrl({ protocol: "https:", host: "chatpop.example" })).toBe(
      `wss://chatpop.example/api/ws?v=${PROTOCOL_VERSION}`,
    );
    expect(websocketUrl({ protocol: "http:", host: "localhost:5173" })).toBe(
      `ws://localhost:5173/api/ws?v=${PROTOCOL_VERSION}`,
    );
  });

  it("never carries the page's path, query or fragment", () => {
    const page = new URL("https://chatpop.example/chat?gallery&v=5#x");
    const url = new URL(websocketUrl(page));
    expect(url.pathname).toBe("/api/ws");
    expect(url.search).toBe(WEBSOCKET_QUERY);
    expect(url.hash).toBe("");
  });
});
