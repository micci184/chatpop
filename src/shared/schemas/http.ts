import { z } from "zod";
import { LIMITS } from "../../config/limits";
import { ProtocolVersionSchema, TimestampSchema } from "./common";

/**
 * HTTP API schemas (same origin, JSON). See docs/protocol.md "HTTP API".
 * The session token itself travels only in an HttpOnly cookie and never appears in a body.
 */

/** `POST /api/session` request body. */
export const CreateSessionRequestSchema = z.strictObject({
  turnstileToken: z.string().min(1).max(LIMITS.turnstileTokenMaxLength),
});

/** `POST /api/session` (201) and `GET /api/session` (200) response body. */
export const SessionInfoResponseSchema = z.strictObject({
  v: ProtocolVersionSchema,
  sessionExpiresAt: TimestampSchema,
});

/**
 * `GET /api/online` (200) response body (PRESENCE-01): the number of anonymous sessions with an open
 * connection, and when it was counted (server time, epoch ms). Only the total, never a breakdown.
 */
export const OnlineResponseSchema = z.strictObject({
  online: z.int().nonnegative(),
  at: TimestampSchema,
});

/** Error codes in HTTP error bodies. */
export const HttpErrorCodeSchema = z.enum([
  "invalid_request",
  "unsupported_media_type",
  "forbidden_origin",
  "turnstile_failed",
  "session_invalid",
  // Passport backup API (PASS-03): no valid sync cookie (signed out, expired, revoked or deleted backup).
  "passport_signed_out",
  // Passport backup API: the recovery phrase matched nothing (one answer for every reason).
  "recovery_failed",
  // Passport backup API: the global cap on stored backups is reached.
  "capacity_reached",
  "upgrade_required",
  "rate_limited",
  "service_unavailable",
  "not_found",
  "internal_error",
]);

/** Every HTTP error response body: `{ "error": "<code>" }`, nothing else. */
export const HttpErrorBodySchema = z.strictObject({
  error: HttpErrorCodeSchema,
});
