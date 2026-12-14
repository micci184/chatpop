import { z } from "zod";
import { COUNTRY_CODES, type CountryCode, isCountryCode } from "../../shared/geo";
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
/**
 * The connection country for POP Passport (PASS-02): an ISO 3166-1 code from `request.cf.country`, set only
 * when it is one of the dataset's codes and Passport runs. Absent otherwise. Never a client value.
 */
export const CONNECTION_COUNTRY_HEADER = "X-Chatpop-Connection-Country";

/** A `sessionId` as issued by src/server/session/token.ts: 256 bits, base64url without padding. */
export const SessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The request the Worker sends to the DO for an accepted upgrade: no client headers are copied. */
export function buildConnectRequest(session: Session, country: CountryCode | null = null): Request {
  const headers: Record<string, string> = {
    Upgrade: "websocket",
    [SESSION_ID_HEADER]: session.sessionId,
    [SESSION_EXPIRES_AT_HEADER]: String(session.expiresAt),
  };
  if (country !== null) headers[CONNECTION_COUNTRY_HEADER] = country;
  return new Request(COORDINATOR_CONNECT_URL, { headers });
}

/** What a well-formed connect request carries. */
export interface ConnectRequest extends Session {
  /** The connection country for Passport, or `null` when none was forwarded. */
  readonly country: CountryCode | null;
}

/** The session carried by a connect request, or `null` if the request is not a well-formed one. */
export function parseConnectRequest(request: Request): ConnectRequest | null {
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
  const country = request.headers.get(CONNECTION_COUNTRY_HEADER);
  if (country !== null && !isCountryCode(country)) return null;
  return { sessionId: sessionId.data, expiresAt: expiresAt.data, country };
}

/** Attachment format version; bump it when the shape changes so old sockets are recognised on restore. */
export const ATTACHMENT_VERSION = 8;

/**
 * POP Passport state of one connection (PASS-02, docs/pop-passport-plan.md §3–§4). Changed only by
 * `queue.join` (the flags) and by relayed messages (`sentIn`, `decidedIn`), never by matching transitions.
 *
 * - `country`: the connection country forwarded by the Worker, or `null`. Used for nothing but the stamp
 *   decision, never logged or sent except inside the partner's stamp, dropped with the connection.
 * - `collect` / `share`: the flags of the latest accepted `queue.join` (both default `false`).
 * - `sentIn`: the match in which this connection last had a `chat.send` relayed.
 * - `decidedIn`: the match whose stamps were decided (once per match, on both sides).
 *
 * Matches are compared by id, so nothing needs resetting when a chat ends.
 */
export const PassportAttachmentSchema = z.strictObject({
  country: z.enum(COUNTRY_CODES).nullable(),
  collect: z.boolean(),
  share: z.boolean(),
  sentIn: MatchIdSchema.nullable(),
  decidedIn: MatchIdSchema.nullable(),
});

export type PassportAttachment = z.infer<typeof PassportAttachmentSchema>;

/** Passport state of a new connection, or of one restored from an older attachment format. */
export function newPassportState(country: CountryCode | null = null): PassportAttachment {
  return { country, collect: false, share: false, sentIn: null, decidedIn: null };
}

/**
 * Everything the DO knows about one connection, stored with `serializeAttachment` on every change so it
 * survives hibernation (limit: 2,048 bytes). The fields are exactly those of docs/architecture.md
 * "Connection attachment": ids, state, match ids, expiries, the waiting profile, the session's limit counters and the
 * Passport state (connection country, join flags, stamp decision) —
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
  /** The session's rate-limit counters and requeue cooldown (I-20). */
  limits: SessionLimitStateSchema,
  /** POP Passport (PASS-02): the connection country, the join flags and the stamp decision. */
  passport: PassportAttachmentSchema,
});

export type ConnectionAttachment = z.infer<typeof ConnectionAttachmentSchema>;

/**
 * Previous formats. Sockets that hibernated under an older Worker still carry them after a deploy; they
 * are read as the current format instead of being closed with `4500`, so they end the normal way (their
 * old client gets `unsupported_version` and reloads).
 *
 * - v7: no `passport` (PASS-02): restored without a country and with both flags off, so no stamp is
 *   issued for a chat that started before the deploy.
 * - v6: the v7 fields plus `endsAt`, the end of a timed chat (TIMER-02, since deferred), which is
 *   dropped: a chat restored from it simply goes on.
 * - v5: the v7 fields.
 * - v4: no `previousPartnerSessionId` (UI-08).
 * - v3: no `locale`, and the profile may still hold the removed conversation `language` (MATCH-01),
 *   which is dropped.
 * - v2: no `profile` and no `locale`.
 */
const AttachmentV7Schema = ConnectionAttachmentSchema.omit({ av: true, passport: true }).extend({
  av: z.literal(7),
});

const AttachmentV6Schema = AttachmentV7Schema.omit({ av: true }).extend({
  av: z.literal(6),
  endsAt: TimestampSchema.nullable(),
});

const AttachmentV5Schema = AttachmentV7Schema.omit({ av: true }).extend({
  av: z.literal(5),
});

const AttachmentV4Schema = AttachmentV7Schema.omit({
  av: true,
  previousPartnerSessionId: true,
}).extend({
  av: z.literal(4),
});

const AttachmentV3Schema = AttachmentV7Schema.omit({
  av: true,
  profile: true,
  locale: true,
  previousPartnerSessionId: true,
}).extend({
  av: z.literal(3),
  profile: ProfileObjectSchema.extend({ language: z.string().optional() }).nullable(),
});

const AttachmentV2Schema = AttachmentV7Schema.omit({
  av: true,
  profile: true,
  locale: true,
  previousPartnerSessionId: true,
}).extend({
  av: z.literal(2),
});

function isEndedLegacy(raw: unknown): boolean {
  return z
    .strictObject({
      av: z.union([
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
        z.literal(7),
      ]),
      ended: z.literal(true),
    })
    .safeParse(raw).success;
}

function upgradeAttachment(raw: unknown): ConnectionAttachment | null {
  const current = ConnectionAttachmentSchema.safeParse(raw);
  if (current.success) return current.data;
  const passport = newPassportState();
  const v7 = AttachmentV7Schema.safeParse(raw);
  if (v7.success) return { ...v7.data, av: ATTACHMENT_VERSION, passport };
  const v6 = AttachmentV6Schema.safeParse(raw);
  if (v6.success) {
    const { endsAt: _dropped, ...rest } = v6.data;
    return { ...rest, av: ATTACHMENT_VERSION, passport };
  }
  const v5 = AttachmentV5Schema.safeParse(raw);
  if (v5.success) return { ...v5.data, av: ATTACHMENT_VERSION, passport };
  const v4 = AttachmentV4Schema.safeParse(raw);
  if (v4.success) {
    return { ...v4.data, av: ATTACHMENT_VERSION, previousPartnerSessionId: null, passport };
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
      passport,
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
        passport,
      }
    : null;
}

/**
 * The attachment of a freshly accepted connection: always `IDLE` (protocol §4), continuing the session's
 * limit state.
 */
export function newAttachment(
  session: Session,
  limits = emptyLimitState(),
  country: CountryCode | null = null,
): ConnectionAttachment {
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
    limits,
    passport: newPassportState(country),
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
