import { z } from "zod";
import { LIMITS } from "../../config/limits";
import { PROTOCOL_VERSION } from "../protocol/constants";

/** `v` field of every frame. */
export const ProtocolVersionSchema = z.literal(PROTOCOL_VERSION);

/**
 * Match identifier: a server-generated, lowercase UUID v4 (`crypto.randomUUID()`).
 * Clients only echo it back; the server authorizes by comparing it with its own pair state.
 */
export const MatchIdSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, "invalid match id");

/**
 * Client-chosen correlation id for `chat.send` → `chat.ack` / `error`.
 * 1–36 characters of `[A-Za-z0-9_-]` (a `crypto.randomUUID()` fits). It carries no authority.
 */
export const ClientMessageIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,36}$/, "invalid client message id");

/** Server time as integer milliseconds since the Unix epoch. */
export const TimestampSchema = z.int().nonnegative();

/** Non-negative integer milliseconds. */
export const DurationMsSchema = z.int().nonnegative();

/**
 * Characters rejected anywhere in chat text:
 * - C0 controls except TAB (U+0009) and LF (U+000A); CR must be normalized to LF by the client
 * - DEL and C1 controls (U+007F–U+009F)
 * - LINE / PARAGRAPH SEPARATOR (U+2028, U+2029)
 * - bidi embeddings / overrides (U+202A–U+202E, incl. RLO) and isolates (U+2066–U+2069)
 * - ZERO WIDTH NO-BREAK SPACE / BOM (U+FEFF) and interlinear annotation controls (U+FFF9–U+FFFB)
 * - noncharacters U+FFFE / U+FFFF and unpaired surrogates
 * LRM / RLM / ALM (U+200E, U+200F, U+061C) and ZWJ / ZWNJ stay allowed: they are needed for
 * right-to-left scripts and emoji and cannot reorder surrounding text on their own.
 */
// Matching control characters is the point of this pattern.
export const FORBIDDEN_TEXT_CHARS =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF\uFFF9-\uFFFB\uFFFE\uFFFF\p{Cs}]/u;

/** Number of Unicode code points (not UTF-16 units, not graphemes). */
export function codePointLength(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

/**
 * Chat message text: 1–500 code points, not whitespace-only, no forbidden characters.
 * The server does not rewrite text; it accepts or rejects it. Clients render it as plain text.
 */
export const MessageTextSchema = z
  .string()
  .max(LIMITS.messageMaxCodePoints * 2, "message too long")
  .refine((t) => codePointLength(t) <= LIMITS.messageMaxCodePoints, "message too long")
  .refine((t) => /\S/u.test(t), "message is empty")
  .refine((t) => !FORBIDDEN_TEXT_CHARS.test(t), "message contains forbidden characters");

/** Server-side session state (plan §6). VERIFYING exists only on the client. */
export const SessionStateSchema = z.enum(["IDLE", "WAITING", "MATCHED", "ENDED"]);

/** Why a queue wait ended without a match. */
export const QueueLeftReasonSchema = z.enum(["cancelled", "expired"]);

/**
 * Why a chat ended, from the receiver's point of view.
 * Being blocked is reported to the blocked side as `partner_left` on purpose.
 */
export const ChatEndedReasonSchema = z.enum(["left", "partner_left", "partner_disconnected", "blocked"]);

/** Initial report categories; I-21 may refine them (with a protocol version bump). */
export const ReportReasonSchema = z.enum([
  "spam",
  "harassment",
  "sexual_content",
  "hate_speech",
  "child_safety",
  "dangerous_or_illegal",
  "other",
]);

/** Error codes carried by the `error` event. See docs/protocol.md for semantics. */
export const ProtocolErrorCodeSchema = z.enum([
  "invalid_frame",
  "frame_too_large",
  "unsupported_version",
  "unknown_event",
  "invalid_event",
  "message_invalid",
  "invalid_state",
  "stale_match",
  "rate_limited",
  "server_busy",
  "session_expired",
  "session_replaced",
  "service_unavailable",
  "internal_error",
]);
