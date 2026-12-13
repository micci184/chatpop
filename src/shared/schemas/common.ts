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
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    "invalid match id",
  );

/**
 * Client-chosen correlation id for `chat.send` → `chat.ack` / `error`.
 * 1–36 characters of `[A-Za-z0-9_-]` (a `crypto.randomUUID()` fits). It carries no authority.
 */
export const ClientMessageIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,36}$/, "invalid client message id");

/**
 * Server-generated id of one relayed reaction (UUID v4), so the receiver can draw each reaction once.
 * Never chosen by a client.
 */
export const ReactionIdSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    "invalid reaction id",
  );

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
 * - deprecated format characters (U+206A–U+206F)
 * - ZERO WIDTH NO-BREAK SPACE / BOM (U+FEFF) and interlinear annotation controls (U+FFF9–U+FFFB)
 * - unpaired surrogates
 * Noncharacters and tag characters outside emoji tag sequences are rejected by `findTextProblem`.
 * LRM / RLM / ALM (U+200E, U+200F, U+061C) and ZWJ / ZWNJ stay allowed: they are needed for
 * right-to-left scripts and emoji and cannot reorder surrounding text on their own.
 */
export const FORBIDDEN_TEXT_CHARS =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point of this pattern
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u206F\uFEFF\uFFF9-\uFFFB\p{Cs}]/u;

/**
 * A "visible" character: anything that is not whitespace, a default-ignorable code point
 * (ZWSP, word joiner, soft hyphen, Hangul fillers, variation selectors, …), a combining mark
 * or BRAILLE PATTERN BLANK. A message needs at least one.
 */
export const VISIBLE_TEXT_CHAR = /[^\s\p{Default_Ignorable_Code_Point}\p{M}\u2800]/u;

/** A valid emoji tag sequence (e.g. subdivision flags): BLACK FLAG, tag characters, CANCEL TAG. */
const EMOJI_TAG_SEQUENCE = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu;
const TAG_CHAR = /[\u{E0000}-\u{E007F}]/u;

/** Unicode noncharacters: U+FDD0–U+FDEF and the last two code points of every plane. */
export function isNoncharacter(codePoint: number): boolean {
  return (codePoint >= 0xfdd0 && codePoint <= 0xfdef) || (codePoint & 0xfffe) === 0xfffe;
}

/** Number of Unicode code points (not UTF-16 units, not graphemes). */
export function codePointLength(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

export type TextProblem = "too_long" | "too_many_lines" | "empty" | "forbidden_char";

/**
 * Check chat message text against the rules in docs/protocol.md §3. Returns the first problem, or null.
 * The server never rewrites text; it accepts or rejects it.
 */
export function findTextProblem(text: string): TextProblem | null {
  if (
    text.length > LIMITS.messageMaxCodePoints * 2 ||
    codePointLength(text) > LIMITS.messageMaxCodePoints
  ) {
    return "too_long";
  }
  if (text.split("\n").length - 1 > LIMITS.messageMaxLineBreaks) return "too_many_lines";
  if (FORBIDDEN_TEXT_CHARS.test(text)) return "forbidden_char";
  for (const ch of text) {
    if (isNoncharacter(ch.codePointAt(0) ?? 0)) return "forbidden_char";
  }
  if (TAG_CHAR.test(text.replace(EMOJI_TAG_SEQUENCE, ""))) return "forbidden_char";
  if (!VISIBLE_TEXT_CHAR.test(text)) return "empty";
  return null;
}

/**
 * Chat message text: 1–500 code points, at most `LIMITS.messageMaxLineBreaks` line breaks,
 * at least one visible character, no forbidden characters. Clients render it as plain text.
 */
export const MessageTextSchema = z.string().superRefine((text, ctx) => {
  const problem = findTextProblem(text);
  if (problem) ctx.addIssue({ code: "custom", message: `message ${problem}` });
});

/** Server-side session state (plan §6). VERIFYING exists only on the client. */
export const SessionStateSchema = z.enum(["IDLE", "WAITING", "MATCHED", "ENDED"]);

/** Why a queue wait ended without a match. */
export const QueueLeftReasonSchema = z.enum(["cancelled", "expired"]);

/**
 * Why a chat ended, from the receiver's point of view.
 * Being blocked is reported to the blocked side as `partner_left` on purpose.
 */
export const ChatEndedReasonSchema = z.enum([
  "left",
  "partner_left",
  "partner_disconnected",
  "blocked",
  "expired",
]);

/**
 * POP reaction kinds (docs/pop-reactions-plan.md §2). Fixed, language-independent ids: the client maps
 * them to its own icons and labels, and nothing else (text, markup, URLs) is ever accepted.
 */
export const REACTIONS = ["good", "heart", "laugh", "celebrate", "pop"] as const;
export const ReactionSchema = z.enum(REACTIONS);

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
  "queue_full",
  "server_busy",
  "policy_violation",
  "session_invalid",
  "session_expired",
  "session_replaced",
  "service_unavailable",
  "internal_error",
]);
