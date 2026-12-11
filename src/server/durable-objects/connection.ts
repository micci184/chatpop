import { z } from "zod";
import { MatchIdSchema, SessionStateSchema, TimestampSchema } from "../../shared/schemas";
import type { Session } from "../session";

/**
 * The contract between the Worker's upgrade route and the Coordinator DO (I-07), and the per-socket
 * attachment that survives hibernation (ADR-003).
 *
 * Nothing here may hold a message body, a session token or cookie, a secret or an IP address.
 */

/**
 * Internal URL the Worker forwards accepted upgrades to. The DO is only reachable through its binding,
 * so this request never comes from a client; the DO still validates it.
 */
export const COORDINATOR_CONNECT_URL = "https://coordinator.internal/connect";

/** Internal headers carrying the verified session. Only these are forwarded: never the cookie. */
export const SESSION_ID_HEADER = "X-Chatpop-Session-Id";
export const SESSION_EXPIRES_AT_HEADER = "X-Chatpop-Session-Expires-At";

/** A `sessionId` as issued by src/server/session/token.ts: 256 bits, base64url without padding. */
export const SessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The request the Worker sends to the DO for an accepted upgrade: no client headers are copied. */
export function buildConnectRequest(session: Session): Request {
  return new Request(COORDINATOR_CONNECT_URL, {
    headers: {
      Upgrade: "websocket",
      [SESSION_ID_HEADER]: session.sessionId,
      [SESSION_EXPIRES_AT_HEADER]: String(session.expiresAt),
    },
  });
}

/** The session carried by a connect request, or `null` if the request is not a well-formed one. */
export function parseConnectRequest(request: Request): Session | null {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.pathname !== new URL(COORDINATOR_CONNECT_URL).pathname) {
    return null;
  }
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return null;
  const sessionId = SessionIdSchema.safeParse(request.headers.get(SESSION_ID_HEADER));
  const expiresAt = TimestampSchema.safeParse(
    Number(request.headers.get(SESSION_EXPIRES_AT_HEADER) ?? Number.NaN),
  );
  if (!sessionId.success || !expiresAt.success) return null;
  return { sessionId: sessionId.data, expiresAt: expiresAt.data };
}

/** Attachment format version; bump it when the shape changes so old sockets are recognised on restore. */
export const ATTACHMENT_VERSION = 1;

/**
 * Everything the DO knows about one connection, stored with `serializeAttachment` on every change so it
 * survives hibernation (limit: 2,048 bytes). The fields are exactly those of docs/architecture.md
 * "Connection attachment": ids, state, match ids and expiries — never message text, tokens, cookies or IPs.
 * Rate-limit state is per session, not per connection, and lives outside the attachment (I-20).
 */
export const ConnectionAttachmentSchema = z.strictObject({
  av: z.literal(ATTACHMENT_VERSION),
  /** Internal session id; also the socket's tag. */
  sessionId: SessionIdSchema,
  /** When the session cookie expires; the connection ends with `session_expired` after it. */
  sessionExpiresAt: TimestampSchema,
  state: SessionStateSchema,
  /** Queue order (FIFO) after restore, while `WAITING` (I-08). */
  waitingSince: TimestampSchema.nullable(),
  /** Queue timeout, while `WAITING` (I-08 / I-12). */
  queueExpiresAt: TimestampSchema.nullable(),
  /** Current match, while `MATCHED` (I-08). */
  matchId: MatchIdSchema.nullable(),
  partnerSessionId: SessionIdSchema.nullable(),
  /** Previous match and partner, for block/report while `ENDED` (protocol §5). */
  lastMatchId: MatchIdSchema.nullable(),
  lastPartnerSessionId: SessionIdSchema.nullable(),
});

export type ConnectionAttachment = z.infer<typeof ConnectionAttachmentSchema>;

/** The attachment of a freshly accepted connection: always `IDLE` (protocol §4). */
export function newAttachment(session: Session): ConnectionAttachment {
  return {
    av: ATTACHMENT_VERSION,
    sessionId: session.sessionId,
    sessionExpiresAt: session.expiresAt,
    state: "IDLE",
    waitingSince: null,
    queueExpiresAt: null,
    matchId: null,
    partnerSessionId: null,
    lastMatchId: null,
    lastPartnerSessionId: null,
  };
}

/** The validated attachment of `ws`, or `null` if it is missing or unreadable. */
export function readAttachment(ws: WebSocket): ConnectionAttachment | null {
  let raw: unknown;
  try {
    raw = ws.deserializeAttachment();
  } catch {
    return null;
  }
  const parsed = ConnectionAttachmentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function writeAttachment(ws: WebSocket, attachment: ConnectionAttachment): void {
  ws.serializeAttachment(attachment);
}
