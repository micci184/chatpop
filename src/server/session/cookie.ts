import { LIMITS } from "../../config/limits";

/**
 * Session cookie (I-06). The `__Host-` prefix makes browsers require `Secure` and `Path=/` and forbid
 * `Domain`, so a sibling subdomain cannot plant or shadow the cookie (cookie tossing / session fixation).
 * `SameSite=Strict` keeps it off every cross-site request, including cross-site WebSocket handshakes;
 * the Origin checks on `POST /api/session` and the WebSocket upgrade are the primary defense.
 */
export const SESSION_COOKIE_NAME = "__Host-chatpop_session";

const MAX_AGE_SECONDS = Math.floor(LIMITS.sessionTtlMs / 1000);

/** `Set-Cookie` value for a newly issued session token. */
export function serializeSessionCookie(token: string): string {
  return `${SESSION_COOKIE_NAME}=${token}; Max-Age=${MAX_AGE_SECONDS}; Path=/; Secure; HttpOnly; SameSite=Strict`;
}

/**
 * The session cookie value from a `Cookie` header, or `null` if it is absent, empty or sent more than once
 * (ambiguous). The value is not validated here; see `verifySessionToken`.
 *
 * Splits on `,` as well as `;`: the runtime joins repeated `Cookie` headers with `", "`, and a comma is
 * not a valid cookie-value character (RFC 6265), so it never occurs inside a session token.
 */
export function readSessionCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  let value: string | null = null;
  for (const pair of cookieHeader.split(/[;,]/)) {
    const eq = pair.indexOf("=");
    if (eq === -1 || pair.slice(0, eq).trim() !== SESSION_COOKIE_NAME) continue;
    if (value !== null) return null;
    value = pair.slice(eq + 1).trim();
  }
  return value || null;
}
