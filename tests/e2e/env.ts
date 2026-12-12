import { TURNSTILE_TEST_SECRET_KEYS } from "../../src/shared/turnstile";

/**
 * Fixed environment of the E2E dev server. Nothing here is a real secret: the session key is a test-only
 * constant that never leaves the local server, and the Turnstile secret is Cloudflare's published
 * "always passes" test key (only accepted by a dev build on a loopback host).
 */
export const E2E_PORT = 5199;
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

/** Test-only HMAC key for session cookies; the fixtures sign cookies with it (tests/e2e/fixtures.ts). */
export const E2E_SESSION_SECRET = "e2e-only-session-secret-not-used-anywhere-else-0123456789";

export const E2E_SERVER_ENV: Record<string, string> = {
  SESSION_SECRET: E2E_SESSION_SECRET,
  TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEYS.pass,
};
