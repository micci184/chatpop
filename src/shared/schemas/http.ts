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

/** Error codes in HTTP error bodies. */
export const HttpErrorCodeSchema = z.enum([
  "invalid_request",
  "unsupported_media_type",
  "forbidden_origin",
  "turnstile_failed",
  "session_invalid",
  "unsupported_version",
  "upgrade_required",
  "rate_limited",
  "server_busy",
  "service_unavailable",
  "not_found",
  "internal_error",
]);

/** Every HTTP error response body: `{ "error": "<code>" }`, nothing else. */
export const HttpErrorBodySchema = z.strictObject({
  error: HttpErrorCodeSchema,
});
