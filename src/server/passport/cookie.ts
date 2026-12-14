import { PASSPORT } from "../../config/passport";

/**
 * The Passport sync cookie (PASS-03, plan §6). Same attributes as the chat session cookie (`__Host-`,
 * `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`), but a separate credential with its own lifetime:
 * `/api/session` and `/api/ws` never read it, and `/api/passport` never reads the session cookie, so no
 * request handler ever holds both.
 */
export const PASSPORT_COOKIE_NAME = "__Host-chatpop_passport";

export function serializePassportCookie(
  token: string,
  maxAgeMs: number = PASSPORT.backup.syncTokenTtlMs,
): string {
  const maxAge = Math.max(0, Math.floor(maxAgeMs / 1000));
  return `${PASSPORT_COOKIE_NAME}=${token}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Strict`;
}

/** Removes the cookie from the browser. */
export function clearPassportCookie(): string {
  return `${PASSPORT_COOKIE_NAME}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict`;
}

/** The cookie value, or `null` if absent, empty or sent more than once (as `readSessionCookie`). */
export function readPassportCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  let value: string | null = null;
  for (const pair of cookieHeader.split(/[;,]/)) {
    const eq = pair.indexOf("=");
    if (eq === -1 || pair.slice(0, eq).trim() !== PASSPORT_COOKIE_NAME) continue;
    if (value !== null) return null;
    value = pair.slice(eq + 1).trim();
  }
  return value || null;
}
