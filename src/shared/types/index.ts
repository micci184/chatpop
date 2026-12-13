import type { z } from "zod";
import type {
  ChatEndedReasonSchema,
  ClientEventSchema,
  ClientEventTypeSchema,
  CreateSessionRequestSchema,
  ErrorEventSchema,
  HttpErrorBodySchema,
  HttpErrorCodeSchema,
  OnlineResponseSchema,
  ProtocolErrorCodeSchema,
  QueueLeftReasonSchema,
  ReactionSchema,
  ReportReasonSchema,
  ServerEventSchema,
  ServerEventTypeSchema,
  SessionInfoResponseSchema,
  SessionStateSchema,
} from "../schemas";

/** Brand-free aliases; identifiers are validated by schema, not by the type system. */
export type MatchId = string;
export type ClientMessageId = string;

export type ClientEvent = z.infer<typeof ClientEventSchema>;
export type ClientEventType = z.infer<typeof ClientEventTypeSchema>;
export type ServerEvent = z.infer<typeof ServerEventSchema>;
export type ServerEventType = z.infer<typeof ServerEventTypeSchema>;
export type ErrorEvent = z.infer<typeof ErrorEventSchema>;

/** Pick one event by its `type`. */
export type ClientEventOf<T extends ClientEventType> = Extract<ClientEvent, { type: T }>;
export type ServerEventOf<T extends ServerEventType> = Extract<ServerEvent, { type: T }>;

/** Server-side session state. */
export type SessionState = z.infer<typeof SessionStateSchema>;
/** Client-side UI state: the server states plus VERIFYING (Turnstile + session + connect). */
export type ClientState = SessionState | "VERIFYING";

export type QueueLeftReason = z.infer<typeof QueueLeftReasonSchema>;
export type ChatEndedReason = z.infer<typeof ChatEndedReasonSchema>;
export type ReportReason = z.infer<typeof ReportReasonSchema>;
/** A POP reaction kind (`good` | `heart` | `laugh` | `celebrate` | `pop`). */
export type Reaction = z.infer<typeof ReactionSchema>;
export type ProtocolErrorCode = z.infer<typeof ProtocolErrorCodeSchema>;

export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;
export type SessionInfoResponse = z.infer<typeof SessionInfoResponseSchema>;
export type OnlineResponse = z.infer<typeof OnlineResponseSchema>;
export type HttpErrorCode = z.infer<typeof HttpErrorCodeSchema>;
export type HttpErrorBody = z.infer<typeof HttpErrorBodySchema>;
