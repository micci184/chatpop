import { createMiddleware } from "hono/factory";
import { LIMITS } from "../../config/limits";
import type { HttpErrorBody } from "../../shared/types";
import type { AppBindings } from "../env";
import { readSessionCookie } from "./cookie";
import { assertSessionSecret, type Session, verifySessionToken } from "./token";

export { SESSION_COOKIE_NAME, serializeSessionCookie } from "./cookie";
export {
  assertSessionSecret,
  createSessionToken,
  SESSION_SECRET_MIN_LENGTH,
  type Session,
  SessionSecretError,
  verifySessionToken,
} from "./token";

/**
 * The verified session of `request`, or `null` when the cookie is missing, malformed, tampered or
 * expired. This is the single session check for every entry point: `GET /api/session` and the
 * WebSocket upgrade (I-07), which must turn `null` into its own rejection (fatal `session_invalid`
 * frame + close 4401) rather than an HTTP 401.
 *
 * Throws `SessionSecretError` when `SESSION_SECRET` is unusable, whether or not a cookie was sent, so a
 * misconfiguration always surfaces: HTTP routes answer `500 internal_error` (app.onError); the WebSocket
 * upgrade (I-07) must map it to close `4500` (no error frame), never to `session_invalid`.
 */
export async function readSession(
  request: Request,
  env: Pick<AppBindings, "SESSION_SECRET">,
  now: number = Date.now(),
): Promise<Session | null> {
  await assertSessionSecret(env.SESSION_SECRET);
  const token = readSessionCookie(request.headers.get("Cookie"));
  if (token === null) return null;
  return verifySessionToken(env.SESSION_SECRET, token, now, LIMITS.sessionTtlMs);
}

/** Hono middleware for HTTP routes: `401 session_invalid` without a valid session, else `c.var.session`. */
export const requireSession = createMiddleware<{
  Bindings: AppBindings;
  Variables: { session: Session };
}>(async (c, next) => {
  const session = await readSession(c.req.raw, c.env);
  if (!session) {
    c.header("Cache-Control", "no-store");
    return c.json({ error: "session_invalid" } satisfies HttpErrorBody, 401);
  }
  c.set("session", session);
  await next();
});
