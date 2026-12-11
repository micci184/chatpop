import { isTurnstileTestKey, TURNSTILE_TEST_SITE_KEYS } from "../../../shared/turnstile";

/**
 * The Turnstile sitekey for this build, from the public build-time variable `VITE_TURNSTILE_SITE_KEY`
 * (a sitekey is public; the secret key lives only in the Worker).
 *
 * - Development builds (`pnpm dev`, tests) fall back to `devFallback`: Cloudflare's "always passes" test
 *   sitekey, so the real Siteverify path runs locally with the test secret from `.dev.vars.example`.
 * - Production builds have no fallback and never use a test sitekey: without a real one the start flow
 *   reports that verification is unavailable (the deployed key is set in I-32), so CI needs no secrets.
 *
 * TODO(I-32): `pnpm build` succeeds without a sitekey on purpose; the deploy workflow must check that
 * `VITE_TURNSTILE_SITE_KEY` is set (and not a test key) before building a deployable bundle.
 */
export function resolveSiteKey(
  configured: string | undefined,
  devFallback: string | null,
): string | null {
  const key = configured?.trim() ?? "";
  if (devFallback !== null) return key || devFallback;
  if (!key || isTurnstileTestKey(key)) return null;
  return key;
}

// `import.meta.env.DEV` stays inline so `vite build` drops the test sitekey from the bundle.
export const TURNSTILE_SITE_KEY = resolveSiteKey(
  import.meta.env.VITE_TURNSTILE_SITE_KEY,
  import.meta.env.DEV ? TURNSTILE_TEST_SITE_KEYS.pass : null,
);
