import { LIMITS } from "../../config/limits";
import {
  ClientEventSchema,
  ClientEventTypeSchema,
  ClientMessageIdSchema,
  ServerEventSchema,
  ServerEventTypeSchema,
} from "../schemas";
import type { ClientEvent, ClientEventType, ProtocolErrorCode, ServerEvent } from "../types";
import { PROTOCOL_VERSION } from "./constants";

/** UTF-8 byte length of a string without relying on TextEncoder (runtime-agnostic). */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export type DecodeFailure = {
  ok: false;
  code: ProtocolErrorCode;
  /** Type of the rejected event, when it was a known event type. */
  rejected?: ClientEventType;
  /** Echo of a well-formed `clientMsgId`, so a failed `chat.send` can be marked. */
  clientMsgId?: string;
  /** Echo of a well-formed `clientReactionId`, so a refused `chat.react` can be settled. */
  clientReactionId?: string;
};

export type DecodeResult<T> = { ok: true; event: T } | DecodeFailure;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only a numeric `v` other than ours is a version mismatch; a missing or non-numeric `v` is malformed. */
function isOtherVersion(v: unknown): boolean {
  return typeof v === "number" && v !== PROTOCOL_VERSION;
}

/**
 * Validate one raw WebSocket frame from a client, in this order:
 * binary → `invalid_frame`; over LIMITS.frameMaxBytes → `frame_too_large`;
 * not a JSON object → `invalid_frame`; numeric `v` ≠ PROTOCOL_VERSION → `unsupported_version`;
 * unknown `type` → `unknown_event`; a string `text` breaking the text rules → `message_invalid`;
 * anything else (incl. missing / non-numeric `v`, missing `text`) → `invalid_event`.
 * Authorization (state, matchId, rate limits) is the server's job after decoding.
 */
export function decodeClientEvent(raw: string | ArrayBuffer): DecodeResult<ClientEvent> {
  if (typeof raw !== "string") return { ok: false, code: "invalid_frame" };
  // Each UTF-16 unit is at least one UTF-8 byte, so long strings fail fast.
  if (raw.length > LIMITS.frameMaxBytes || utf8ByteLength(raw) > LIMITS.frameMaxBytes) {
    return { ok: false, code: "frame_too_large" };
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, code: "invalid_frame" };
  }
  if (!isPlainObject(data)) return { ok: false, code: "invalid_frame" };
  if (isOtherVersion(data.v)) return { ok: false, code: "unsupported_version" };

  const type = ClientEventTypeSchema.safeParse(data.type);
  if (!type.success) return { ok: false, code: "unknown_event" };

  const parsed = ClientEventSchema.safeParse(data);
  if (parsed.success) return { ok: true, event: parsed.data };

  const failure: DecodeFailure = {
    ok: false,
    code:
      typeof data.text === "string" && parsed.error.issues.some((issue) => issue.path[0] === "text")
        ? "message_invalid"
        : "invalid_event",
    rejected: type.data,
  };
  const clientMsgId = ClientMessageIdSchema.safeParse(data.clientMsgId);
  if (type.data === "chat.send" && clientMsgId.success) failure.clientMsgId = clientMsgId.data;
  const clientReactionId = ClientMessageIdSchema.safeParse(data.clientReactionId);
  if (type.data === "chat.react" && clientReactionId.success) {
    failure.clientReactionId = clientReactionId.data;
  }
  return failure;
}

/**
 * Validate one frame from the server on the client. Failures mean a client/server version
 * mismatch or a bug; the client should treat the connection as broken.
 */
export function decodeServerEvent(raw: string | ArrayBuffer): DecodeResult<ServerEvent> {
  if (typeof raw !== "string") return { ok: false, code: "invalid_frame" };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, code: "invalid_frame" };
  }
  if (!isPlainObject(data)) return { ok: false, code: "invalid_frame" };
  if (isOtherVersion(data.v)) return { ok: false, code: "unsupported_version" };
  if (!ServerEventTypeSchema.safeParse(data.type).success)
    return { ok: false, code: "unknown_event" };
  const parsed = ServerEventSchema.safeParse(data);
  return parsed.success ? { ok: true, event: parsed.data } : { ok: false, code: "invalid_event" };
}

/** Serialize an event for `WebSocket#send`. Field order is not significant (except PING_FRAME). */
export function encodeEvent(event: ClientEvent | ServerEvent): string {
  return JSON.stringify(event);
}
