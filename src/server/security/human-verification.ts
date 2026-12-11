import type { AppBindings } from "../env";

/**
 * Human verification for `POST /api/session`.
 *
 * Turnstile Siteverify is implemented in I-19. Until then the production verifier rejects every token
 * (fail closed: no sessions can be created outside local development). The development stub accepts any
 * token, and is selected only when BOTH hold:
 *
 * 1. `DEV_TURNSTILE_STUB` is exactly `"true"` — a variable that may only live in a local `.dev.vars`
 *    (wrangler.jsonc must never define it; checked by tests/integration/routing/production-config.test.ts);
 * 2. the request targets a loopback host (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]`), so even a
 *    misconfigured deployment cannot use it on a real hostname.
 */
export type VerifyHuman = (token: string) => Promise<boolean>;

export const rejectUntilTurnstileIsImplemented: VerifyHuman = async () => false;

export const developmentStub: VerifyHuman = async (token) => token.length > 0;

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

/** Whether the development stub is active for this environment and request URL. */
export function isDevelopmentStubEnabled(
  env: Pick<AppBindings, "DEV_TURNSTILE_STUB">,
  requestUrl: string,
): boolean {
  return env.DEV_TURNSTILE_STUB === "true" && isLoopbackHost(new URL(requestUrl).hostname);
}

export function resolveVerifyHuman(
  env: Pick<AppBindings, "DEV_TURNSTILE_STUB">,
  requestUrl: string,
): VerifyHuman {
  return isDevelopmentStubEnabled(env, requestUrl)
    ? developmentStub
    : rejectUntilTurnstileIsImplemented;
}
