import { TURNSTILE_ACTION } from "../../shared/turnstile";
import { type TurnstileResult, verifyTurnstile } from "./turnstile";

/**
 * Human verification for `POST /api/session`: Cloudflare Turnstile Siteverify (I-19, ./turnstile.ts).
 *
 * Every build, `pnpm dev` included, runs the real Siteverify call. Local development uses Cloudflare's
 * published test keys (`.dev.vars.example`), which Siteverify answers without checking the hostname or
 * action. Test secret keys are therefore accepted only when BOTH hold:
 *
 * 1. the Worker was compiled by the Vite dev server (`pnpm dev`) or Vitest: `import.meta.env.DEV` is a
 *    build-time constant that `vite build` replaces with `false`, so this branch is removed from the
 *    deployed bundle (checked by tests/integration/routing/turnstile-build.test.ts against a real build);
 * 2. the request targets a loopback host (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]`).
 *
 * `import.meta.env.DEV` follows Vite's mode, which follows `NODE_ENV`: deployable builds must run with `NODE_ENV`
 * unset or `production`. The deploy workflow (I-28) builds with `NODE_ENV=production` and runs
 * tests/integration/routing/turnstile-build.test.ts (part of `pnpm test`) before deploying.
 *
 * Anywhere else a test secret key is a misconfiguration (`TurnstileSecretError`, 500), never a pass.
 * No runtime variable can relax this: a deployable switch would be one mistake away from production.
 */
export type VerifyHuman = (token: string) => Promise<TurnstileResult>;

export interface HumanVerificationOptions {
  /** Test seam for Siteverify. */
  fetch?: typeof fetch;
  /** The widget action the token must carry: `TURNSTILE_ACTION` (start a chat) unless given. */
  action?: string;
}

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

/** Whether test secret keys may answer a request to `requestUrl` in a build where `isDevBuild`. */
export function isTestSecretAllowed(isDevBuild: boolean, requestUrl: string): boolean {
  return isDevBuild && isLoopbackHost(new URL(requestUrl).hostname);
}

export function resolveVerifyHuman(
  requestUrl: string,
  secret: string | undefined,
  options: HumanVerificationOptions = {},
): VerifyHuman {
  // Keep `import.meta.env.DEV` inline so `vite build` folds this to `false` and drops the helper.
  const allowTestSecret = import.meta.env.DEV ? isTestSecretAllowed(true, requestUrl) : false;
  const expectedHostname = new URL(requestUrl).hostname;
  const { action = TURNSTILE_ACTION, ...rest } = options;
  return (token) =>
    verifyTurnstile(token, {
      secret,
      expectedHostname,
      expectedAction: action,
      allowTestSecret,
      ...rest,
    });
}
