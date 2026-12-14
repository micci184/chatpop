import { existsSync, readFileSync } from "node:fs";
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

/** Test-only HMAC key for POP Passport stamps (PASS-02). */
export const E2E_PASSPORT_STAMP_SECRET = "e2e-only-passport-stamp-secret-not-used-elsewhere-0123";

export const E2E_SERVER_ENV: Record<string, string> = {
  SESSION_SECRET: E2E_SESSION_SECRET,
  TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEYS.pass,
  PASSPORT_STAMP_SECRET: E2E_PASSPORT_STAMP_SECRET,
  // `request.cf` is the local placeholder (country `US`) instead of the developer's real lookup, so the
  // connection country is the same on every machine and CI (tests/e2e/passport.spec.ts).
  CLOUDFLARE_CF_FETCH_ENABLED: "false",
};

/**
 * Wrangler reads the Worker's dev variables ONLY from `.dev.vars` when that file exists, and mixes in the
 * process environment only when it does not (`.env` is read then too). A developer's own `.dev.vars`
 * would therefore replace `E2E_SERVER_ENV`, and the server would sign sessions with another secret than
 * the fixtures: every test would time out. Refuse to start instead, with the reason.
 *
 * Returns the problem, or `null` if the E2E server will get exactly `E2E_SERVER_ENV`.
 */
export function localDevVarsProblem(cwd: string): string | null {
  if (existsSync(`${cwd}/.dev.vars`)) {
    return (
      "E2E tests cannot run while .dev.vars exists: Wrangler would load it instead of the E2E test " +
      "values (tests/e2e/env.ts). Move it aside (e.g. `mv .dev.vars .dev.vars.local`) while running " +
      "`pnpm test:e2e`, then move it back."
    );
  }
  const dotenv = `${cwd}/.env`;
  if (
    existsSync(dotenv) &&
    /^\s*(SESSION_SECRET|TURNSTILE_SECRET_KEY|PASSPORT_STAMP_SECRET)\s*=/m.test(
      readFileSync(dotenv, "utf8"),
    )
  ) {
    return (
      "E2E tests cannot run while .env defines SESSION_SECRET, TURNSTILE_SECRET_KEY or " +
      "PASSPORT_STAMP_SECRET: Wrangler could " +
      "load them instead of the E2E test values (tests/e2e/env.ts). Remove them from .env (use .dev.vars " +
      "for local secrets, moved aside while running `pnpm test:e2e`)."
    );
  }
  return null;
}
