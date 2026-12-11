/**
 * Human verification for `POST /api/session`.
 *
 * Turnstile Siteverify is implemented in I-19. Until then the deployed verifier rejects every token
 * (fail closed: no sessions can be created outside local development). The development stub accepts any
 * token, and is selected only when BOTH hold:
 *
 * 1. the Worker was compiled by the Vite dev server (`pnpm dev`) or Vitest: `import.meta.env.DEV` is a
 *    build-time constant that `vite build` replaces with `false`, so the stub branch is removed from the
 *    deployed bundle (checked by tests/integration/routing/dev-stub.test.ts against a real build);
 * 2. the request targets a loopback host (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]`).
 *
 * No runtime variable can turn the stub on: Wrangler only loads `.dev.vars` keys declared in
 * `secrets.required`, and a deployable switch would be one misconfiguration away from production.
 */
export type VerifyHuman = (token: string) => Promise<boolean>;

export const rejectUntilTurnstileIsImplemented: VerifyHuman = async () => false;

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

/** Whether the development stub may answer a request to `requestUrl` in a build where `isDevBuild`. */
export function isDevelopmentStubEnabled(isDevBuild: boolean, requestUrl: string): boolean {
  return isDevBuild && isLoopbackHost(new URL(requestUrl).hostname);
}

export function resolveVerifyHuman(requestUrl: string): VerifyHuman {
  // Keep `import.meta.env.DEV` inline so `vite build` folds this to `false` and drops the stub.
  if (import.meta.env.DEV && isDevelopmentStubEnabled(true, requestUrl)) {
    return async (token) => token.length > 0;
  }
  return rejectUntilTurnstileIsImplemented;
}
