import { z } from "zod";
import {
  MatchIdSchema,
  MatchLocaleSchema,
  ProfileObjectSchema,
  ProfileSchema,
  SessionStateSchema,
  TimestampSchema,
} from "../../shared/schemas";
import { emptyLimitState, SessionLimitStateSchema } from "../security/rate-limit";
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
export const ATTACHMENT_VERSION = 6;

/**
 * Everything the DO knows about one connection, stored with `serializeAttachment` on every change so it
 * survives hibernation (limit: 2,048 bytes). The fields are exactly those of docs/architecture.md
 * "Connection attachment": ids, state, match ids, expiries, the waiting profile and the session's limit counters —
 * never message text, tokens, cookies or IPs. Limit state is per session: it is carried here only while this is the
 * session's live connection, and moves to DO storage between connections (`LimitStore`, I-20).
 */
export const ConnectionAttachmentSchema = z.strictObject({
  av: z.literal(ATTACHMENT_VERSION),
  /** Internal session id; also the socket's tag. */
  sessionId: SessionIdSchema,
  /** When the session cookie expires; the connection ends with `session_expired` after it. */
  sessionExpiresAt: TimestampSchema,
  state: SessionStateSchema,
  /** When the connection joined the queue, while `WAITING`; orders the queue on restore (I-08). */
  waitingSince: TimestampSchema.nullable(),
  /** Queue timeout, while `WAITING` (I-08 / I-12). */
  queueExpiresAt: TimestampSchema.nullable(),
  /** Current match, while `MATCHED` (I-08). */
  matchId: MatchIdSchema.nullable(),
  partnerSessionId: SessionIdSchema.nullable(),
  /** Previous match and partner, for block/report while `ENDED` (protocol §5). */
  lastMatchId: MatchIdSchema.nullable(),
  lastPartnerSessionId: SessionIdSchema.nullable(),
  /** The optional profile given with `queue.join`, while `WAITING` only (never logged). */
  profile: ProfileSchema.nullable(),
  /** The display language reported with `queue.join`, while `WAITING` only: a matching hint (MATCH-01). */
  locale: MatchLocaleSchema.nullable(),
  /**
   * The partner of the chat before this queue entry, while `WAITING` only: paired again only if nobody
   * else is eligible (UI-08).
   */
  previousPartnerSessionId: SessionIdSchema.nullable(),
  /** When the chat ends, while `MATCHED` only; equal on both sides of a pair (TIMER-02). */
  endsAt: TimestampSchema.nullable(),
  /** The session's rate-limit counters and requeue cooldown (I-20). */
  limits: SessionLimitStateSchema,
});

export type ConnectionAttachment = z.infer<typeof ConnectionAttachmentSchema>;

/**
 * Previous formats. Sockets that hibernated under an older Worker still carry them after a deploy; they
 * are read as the current format instead of being closed with `4500`, so they end the normal way (their
 * old client gets `unsupported_version` and reloads).
 *
 * - v5: no `endsAt` (TIMER-02). A chat restored from it gets `endsAt: 0` on both sides (the same value,
 *   so the pair is kept), which has passed: it ends at once with `chat.ended{expired}`.
 * - v4: no `previousPartnerSessionId` (UI-08).
 * - v3: no `locale`, and the profile may still hold the removed conversation `language` (MATCH-01),
 *   which is dropped.
 * - v2: no `profile` and no `locale`.
 */
const AttachmentV5Schema = ConnectionAttachmentSchema.omit({ av: true, endsAt: true }).extend({
  av: z.literal(5),
});

const AttachmentV4Schema = ConnectionAttachmentSchema.omit({
  av: true,
  previousPartnerSessionId: true,
  endsAt: true,
}).extend({
  av: z.literal(4),
});

const AttachmentV3Schema = ConnectionAttachmentSchema.omit({
  av: true,
  profile: true,
  locale: true,
  previousPartnerSessionId: true,
  endsAt: true,
}).extend({
  av: z.literal(3),
  profile: ProfileObjectSchema.extend({ language: z.string().optional() }).nullable(),
});

const AttachmentV2Schema = ConnectionAttachmentSchema.omit({
  av: true,
  profile: true,
  locale: true,
  previousPartnerSessionId: true,
  endsAt: true,
}).extend({
  av: z.literal(2),
});

function isEndedLegacy(raw: unknown): boolean {
  return z
    .strictObject({
      av: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
      ended: z.literal(true),
    })
    .safeParse(raw).success;
}

/** `endsAt` for a record from a format without it: `0` (long past) while `MATCHED`, else none. */
function legacyEndsAt(state: ConnectionAttachment["state"]): number | null {
  return state === "MATCHED" ? 0 : null;
}

function upgradeAttachment(raw: unknown): ConnectionAttachment | null {
  const current = ConnectionAttachmentSchema.safeParse(raw);
  if (current.success) return current.data;
  const v5 = AttachmentV5Schema.safeParse(raw);
  if (v5.success) {
    return { ...v5.data, av: ATTACHMENT_VERSION, endsAt: legacyEndsAt(v5.data.state) };
  }
  const v4 = AttachmentV4Schema.safeParse(raw);
  if (v4.success) {
    return {
      ...v4.data,
      av: ATTACHMENT_VERSION,
      previousPartnerSessionId: null,
      endsAt: legacyEndsAt(v4.data.state),
    };
  }
  const v3 = AttachmentV3Schema.safeParse(raw);
  if (v3.success) {
    const { profile, ...rest } = v3.data;
    let kept: ConnectionAttachment["profile"] = null;
    if (profile) {
      const { language: _dropped, ...fields } = profile;
      kept = fields;
    }
    return {
      ...rest,
      av: ATTACHMENT_VERSION,
      profile: kept,
      locale: null,
      previousPartnerSessionId: null,
      endsAt: legacyEndsAt(rest.state),
    };
  }
  const v2 = AttachmentV2Schema.safeParse(raw);
  return v2.success
    ? {
        ...v2.data,
        av: ATTACHMENT_VERSION,
        profile: null,
        locale: null,
        previousPartnerSessionId: null,
        endsAt: legacyEndsAt(v2.data.state),
      }
    : null;
}

/**
 * The attachment of a freshly accepted connection: always `IDLE` (protocol §4), continuing the session's
 * limit state.
 */
export function newAttachment(session: Session, limits = emptyLimitState()): ConnectionAttachment {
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
    profile: null,
    locale: null,
    previousPartnerSessionId: null,
    endsAt: null,
    limits,
  };
}

/**
 * Attachment of a connection that is over (replaced, expired, invalid, closed) but whose socket may still
 * linger in `ctx.getWebSockets()` while CLOSING. It carries no ids or state, so nothing — a restore after
 * hibernation, a late frame or a late close — can act on the old connection's session or match again.
 */
export const EndedAttachmentSchema = z.strictObject({
  av: z.literal(ATTACHMENT_VERSION),
  ended: z.literal(true),
});

export type EndedAttachment = z.infer<typeof EndedAttachmentSchema>;

/** Rewrite `ws`'s attachment to the terminal marker. Call before closing a connection the server ends. */
export function markEnded(ws: WebSocket): void {
  ws.serializeAttachment({ av: ATTACHMENT_VERSION, ended: true } satisfies EndedAttachment);
}

/** What the attachment of `ws` says: a live connection, an ended one, or nothing trustworthy. */
export type SocketRecord =
  | { kind: "live"; attachment: ConnectionAttachment }
  | { kind: "ended" }
  | { kind: "invalid" };

export function readSocket(ws: WebSocket): SocketRecord {
  let raw: unknown;
  try {
    raw = ws.deserializeAttachment();
  } catch {
    return { kind: "invalid" };
  }
  if (EndedAttachmentSchema.safeParse(raw).success) return { kind: "ended" };
  if (isEndedLegacy(raw)) return { kind: "ended" };
  const attachment = upgradeAttachment(raw);
  return attachment ? { kind: "live", attachment } : { kind: "invalid" };
}

/** The validated attachment of a live connection, or `null` if it ended or is unreadable. */
export function readAttachment(ws: WebSocket): ConnectionAttachment | null {
  const record = readSocket(ws);
  return record.kind === "live" ? record.attachment : null;
}

export function writeAttachment(ws: WebSocket, attachment: ConnectionAttachment): void {
  ws.serializeAttachment(attachment);
}
