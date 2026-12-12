import { Hono } from "hono";
import { LIMITS } from "../../config/limits";
import { PROTOCOL_VERSION } from "../../shared/protocol";
import { CreateSessionRequestSchema } from "../../shared/schemas";
import type { HttpErrorBody, SessionInfoResponse } from "../../shared/types";
import type { AppBindings } from "../env";
import { isEmergencyStopOn } from "../security/emergency-stop";
import { resolveVerifyHuman } from "../security/human-verification";
import { isAllowedOrigin } from "../security/origin";
import {
  assertSessionSecret,
  createSessionToken,
  requireSession,
  type Session,
  serializeSessionCookie,
} from "../session";

/** Upper bound on the `POST /api/session` body; a valid body is far smaller (token ≤ 2,048 chars). */
const MAX_BODY_BYTES = 4 * 1024;

function sessionInfo(session: Session): SessionInfoResponse {
  return { v: PROTOCOL_VERSION, sessionExpiresAt: session.expiresAt };
}

function errorBody(error: HttpErrorBody["error"]): HttpErrorBody {
  return { error };
}

function isJsonContentType(value: string | undefined): boolean {
  return value?.split(";")[0]?.trim().toLowerCase() === "application/json";
}

/** Reads at most `maxBytes` of the body as UTF-8; `null` if it is larger or not valid UTF-8. */
async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) <= maxBytes)) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * `POST /api/session` and `GET /api/session` (docs/protocol.md §2). Responses are never cached.
 * During an emergency stop both answer `503 service_unavailable` before anything else (protocol §9).
 * Session creation has no rate limit of its own yet (`429` is reserved): every session needs a fresh,
 * single-use Turnstile token, and a per-client limit would need a client key such as the IP, which is
 * not read (decided in I-24: docs/operations.md §3).
 */
export const sessionRoutes = new Hono<{ Bindings: AppBindings }>();

sessionRoutes.use(async (c, next) => {
  if (isEmergencyStopOn(c.env)) {
    c.header("Cache-Control", "no-store");
    return c.json(errorBody("service_unavailable"), 503);
  }
  await next();
  c.header("Cache-Control", "no-store");
});

sessionRoutes.post("/", async (c) => {
  // CSRF / login-CSRF: only the app's own origin may create sessions.
  if (!isAllowedOrigin(c.req.raw)) return c.json(errorBody("forbidden_origin"), 403);
  if (!isJsonContentType(c.req.header("Content-Type"))) {
    return c.json(errorBody("unsupported_media_type"), 415);
  }

  const text = await readBoundedText(c.req.raw, MAX_BODY_BYTES);
  if (text === null) return c.json(errorBody("invalid_request"), 400);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return c.json(errorBody("invalid_request"), 400);
  }
  const body = CreateSessionRequestSchema.safeParse(json);
  if (!body.success) return c.json(errorBody("invalid_request"), 400);

  await assertSessionSecret(c.env.SESSION_SECRET);
  // Throws TurnstileSecretError (500) before any network call if the secret is missing or a test key
  // outside local development. Siteverify being down is 503 (an outage for everyone, still fail closed);
  // every rejection of the token is the same 403. Finer reasons stay internal.
  const verifyHuman = resolveVerifyHuman(c.req.url, c.env.TURNSTILE_SECRET_KEY);
  const verdict = await verifyHuman(body.data.turnstileToken);
  if (!verdict.success) {
    if (verdict.reason === "unavailable" || verdict.reason === "invalid_response") {
      return c.json(errorBody("service_unavailable"), 503);
    }
    return c.json(errorBody("turnstile_failed"), 403);
  }

  const { token, session } = await createSessionToken(
    c.env.SESSION_SECRET,
    Date.now(),
    LIMITS.sessionTtlMs,
  );
  c.header("Set-Cookie", serializeSessionCookie(token));
  return c.json(sessionInfo(session), 201);
});

sessionRoutes.get("/", requireSession, (c) => c.json(sessionInfo(c.var.session), 200));
