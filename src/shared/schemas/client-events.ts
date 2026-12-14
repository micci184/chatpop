import { z } from "zod";
import { PassportFlagsSchema } from "../passport";
import {
  ClientMessageIdSchema,
  MatchIdSchema,
  MessageTextSchema,
  ProtocolVersionSchema,
  ReactionSchema,
  ReportReasonSchema,
} from "./common";
import { MatchLocaleSchema, ProfileSchema } from "./profile";

/**
 * Client → server events. Every object is strict: unknown fields are rejected.
 * `matchId` is never a destination: the server routes by its own pair state and only
 * checks that the echoed id equals the current (or, for block/report, the last) match.
 */

/** Heartbeat. Normally answered by the runtime auto-response (see PING_FRAME). */
export const PingEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("ping"),
});

/**
 * Start waiting for a partner. Allowed in IDLE, or in ENDED after the requeue cooldown. `profile` is the
 * optional top-screen profile (every field optional), handed to the partner. `locale` is the display
 * language: a hint that prefers, never requires, a partner with the same one, and is never passed on.
 * `passport` carries the POP Passport flags (both default `false`, PASS-02); they apply until the next join.
 */
export const QueueJoinEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("queue.join"),
  profile: ProfileSchema.optional(),
  locale: MatchLocaleSchema.optional(),
  passport: PassportFlagsSchema.optional(),
});

/** Stop waiting. Allowed in WAITING. */
export const QueueCancelEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("queue.cancel"),
});

/** Send a message to the current partner. Allowed in MATCHED for the current match. */
export const ChatSendEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.send"),
  matchId: MatchIdSchema,
  clientMsgId: ClientMessageIdSchema,
  text: MessageTextSchema,
});

/** Typing indicator. Allowed in MATCHED for the current match. */
export const ChatTypingClientEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.typing"),
  matchId: MatchIdSchema,
  typing: z.boolean(),
});

/** End the current chat. Allowed in MATCHED for the current match. */
export const ChatLeaveEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.leave"),
  matchId: MatchIdSchema,
});

/** Block the partner of the current match, or of the last match while ENDED. Ends an active chat. */
export const ChatBlockEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.block"),
  matchId: MatchIdSchema,
});

/** Report the partner of the current match, or of the last match while ENDED. Does not end the chat. */
export const ChatReportEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.report"),
  matchId: MatchIdSchema,
  reason: ReportReasonSchema,
});

/**
 * Send a POP reaction to the current partner. Allowed in MATCHED for the current match, within the
 * session's reaction limits. `clientReactionId` comes back in `chat.reacted` only; the partner never sees it.
 */
export const ChatReactEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.react"),
  matchId: MatchIdSchema,
  clientReactionId: ClientMessageIdSchema,
  reaction: ReactionSchema,
});

export const ClientEventSchema = z.discriminatedUnion("type", [
  PingEventSchema,
  QueueJoinEventSchema,
  QueueCancelEventSchema,
  ChatSendEventSchema,
  ChatTypingClientEventSchema,
  ChatLeaveEventSchema,
  ChatBlockEventSchema,
  ChatReportEventSchema,
  ChatReactEventSchema,
]);

export const CLIENT_EVENT_TYPES = [
  "ping",
  "queue.join",
  "queue.cancel",
  "chat.send",
  "chat.typing",
  "chat.leave",
  "chat.block",
  "chat.report",
  "chat.react",
] as const;

export const ClientEventTypeSchema = z.enum(CLIENT_EVENT_TYPES);
