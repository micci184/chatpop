import { z } from "zod";
import { StampSchema } from "../passport";
import { isFatalErrorCode, requiresRetryAfter } from "../protocol/errors";
import { ClientEventTypeSchema } from "./client-events";
import {
  ChatEndedReasonSchema,
  ClientMessageIdSchema,
  DurationMsSchema,
  MatchIdSchema,
  MessageTextSchema,
  ProtocolErrorCodeSchema,
  ProtocolVersionSchema,
  QueueLeftReasonSchema,
  ReactionIdSchema,
  ReactionSchema,
  TimestampSchema,
} from "./common";
import { ProfileSchema } from "./profile";

/** Server → client events. Strict objects, like client events. */

/** Answer to `ping`. Normally produced by the runtime auto-response (see PONG_FRAME). */
export const PongEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("pong"),
});

/** First frame after the WebSocket is accepted. The session is now IDLE. */
export const SessionReadyEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("session.ready"),
  sessionExpiresAt: TimestampSchema,
});

/** The session entered the waiting queue (answer to `queue.join`). */
export const QueueWaitingEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("queue.waiting"),
  expiresAt: TimestampSchema,
});

/** The session left the queue without a match: cancelled by the client or expired. Now IDLE. */
export const QueueLeftEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("queue.left"),
  reason: QueueLeftReasonSchema,
});

/** A partner was found. Now MATCHED with this match id. `partner` is what the partner chose to share. */
export const MatchFoundEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("match.found"),
  matchId: MatchIdSchema,
  partner: ProfileSchema,
});

/** A message from the partner. */
export const ChatMessageEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.message"),
  matchId: MatchIdSchema,
  text: MessageTextSchema,
  sentAt: TimestampSchema,
});

/** The server accepted and relayed a `chat.send`. Not a delivery or read receipt. */
export const ChatAckEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.ack"),
  matchId: MatchIdSchema,
  clientMsgId: ClientMessageIdSchema,
  sentAt: TimestampSchema,
});

/** The partner's typing state. `typing: true` expires after LIMITS.typingTtlMs without a refresh. */
export const ChatTypingServerEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.typing"),
  matchId: MatchIdSchema,
  typing: z.boolean(),
});

/** The chat ended. Now ENDED; the match id is dead except for block/report. */
export const ChatEndedEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.ended"),
  matchId: MatchIdSchema,
  reason: ChatEndedReasonSchema,
});

/** The block was recorded (answer to `chat.block`). */
export const ChatBlockedEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.blocked"),
  matchId: MatchIdSchema,
});

/** The report was accepted (answer to `chat.report`). Says nothing about any outcome. */
export const ChatReportedEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.reported"),
  matchId: MatchIdSchema,
});

/** The server accepted and relayed a `chat.react` (answer to the sender). Not a delivery receipt. */
export const ChatReactedEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.reacted"),
  matchId: MatchIdSchema,
  clientReactionId: ClientMessageIdSchema,
  reaction: ReactionSchema,
  sentAt: TimestampSchema,
});

/** The partner's POP reaction. `reactionId` is the server's, unique per relayed reaction. */
export const ChatReactionEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("chat.reaction"),
  matchId: MatchIdSchema,
  reactionId: ReactionIdSchema,
  reaction: ReactionSchema,
  sentAt: TimestampSchema,
});

/**
 * A rejected event or a server-side condition. `fatal` is fixed per code (FATAL_ERROR_CLOSE_CODES); `fatal: true` means the server closes the
 * connection right after this frame (see CloseCode); the client must reset to IDLE.
 */
export const ErrorEventSchema = z
  .strictObject({
    v: ProtocolVersionSchema,
    type: z.literal("error"),
    code: ProtocolErrorCodeSchema,
    fatal: z.boolean(),
    /** Type of the rejected client event, when known. */
    rejected: ClientEventTypeSchema.optional(),
    /** Echoed for a rejected `chat.send`, so the client can mark that message as failed. */
    clientMsgId: ClientMessageIdSchema.optional(),
    /** Echoed for a rejected `chat.react`, so the client knows which reaction was refused. */
    clientReactionId: ClientMessageIdSchema.optional(),
    /** Required for `rate_limited` / `queue_full` / `server_busy` / `closed`, absent otherwise. */
    retryAfterMs: DurationMsSchema.optional(),
  })
  .superRefine((event, ctx) => {
    if (event.fatal !== isFatalErrorCode(event.code)) {
      ctx.addIssue({
        code: "custom",
        path: ["fatal"],
        message: "fatal does not match the error code",
      });
    }
    if (event.clientReactionId !== undefined && event.rejected !== "chat.react") {
      ctx.addIssue({
        code: "custom",
        path: ["clientReactionId"],
        message: "clientReactionId is only echoed for a rejected chat.react",
      });
    }
    if ((event.retryAfterMs !== undefined) !== requiresRetryAfter(event.code)) {
      ctx.addIssue({
        code: "custom",
        path: ["retryAfterMs"],
        message: "retryAfterMs does not match the error code",
      });
    }
  });

/**
 * A POP Passport stamp for the partner's connection country (PASS-02): sent once per match to a side that
 * collects, when both sides have had a message relayed and the partner shares its country. Never after
 * `chat.ended`. The stamp is the only place the partner's country appears.
 */
export const PassportStampEventSchema = z.strictObject({
  v: ProtocolVersionSchema,
  type: z.literal("passport.stamp"),
  matchId: MatchIdSchema,
  stamp: StampSchema,
});

export const ServerEventSchema = z.discriminatedUnion("type", [
  PongEventSchema,
  SessionReadyEventSchema,
  QueueWaitingEventSchema,
  QueueLeftEventSchema,
  MatchFoundEventSchema,
  ChatMessageEventSchema,
  ChatAckEventSchema,
  ChatTypingServerEventSchema,
  ChatEndedEventSchema,
  ChatBlockedEventSchema,
  ChatReportedEventSchema,
  ChatReactedEventSchema,
  ChatReactionEventSchema,
  PassportStampEventSchema,
  ErrorEventSchema,
]);

export const SERVER_EVENT_TYPES = [
  "pong",
  "session.ready",
  "queue.waiting",
  "queue.left",
  "match.found",
  "chat.message",
  "chat.ack",
  "chat.typing",
  "chat.ended",
  "chat.blocked",
  "chat.reported",
  "chat.reacted",
  "chat.reaction",
  "passport.stamp",
  "error",
] as const;

export const ServerEventTypeSchema = z.enum(SERVER_EVENT_TYPES);
