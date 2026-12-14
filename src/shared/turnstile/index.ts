/**
 * Turnstile values shared by the SPA (widget) and the Worker (Siteverify). Runtime-agnostic.
 *
 * Test keys are Cloudflare's published dummy keys
 * (https://developers.cloudflare.com/turnstile/troubleshooting/testing/). They are public, work on any
 * hostname, and must never be used by a deployed build: the Worker refuses a test secret key outside a
 * development build on a loopback host, and a production SPA build refuses a test sitekey.
 */

/** Action sent by the widget and required by the Worker for `POST /api/session` (≤ 32 chars, [A-Za-z0-9_-]). */
export const TURNSTILE_ACTION = "start";

/**
 * Action for the POP Passport backup (PASS-03): `POST /api/passport` (turn the backup on) and
 * `POST /api/passport/restore`. A token from the chat start cannot be used here, nor the other way round.
 */
export const PASSPORT_TURNSTILE_ACTION = "passport";

/** Script origin. The CSP (I-22) must allow it in `script-src` and `frame-src`. */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/** Explicit-render script URL; loaded on demand, never proxied or cached. */
export const TURNSTILE_SCRIPT_URL = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;

/** Published test sitekeys (client). */
export const TURNSTILE_TEST_SITE_KEYS = {
  /** Always passes, visible widget. The default for `pnpm dev`. */
  pass: "1x00000000000000000000AA",
  /** Always fails, visible widget. */
  block: "2x00000000000000000000AB",
  /** Always passes, invisible widget. */
  passInvisible: "1x00000000000000000000BB",
  /** Always fails, invisible widget. */
  blockInvisible: "2x00000000000000000000BB",
  /** Forces an interactive challenge, visible widget. */
  interactive: "3x00000000000000000000FF",
} as const;

/** Published test secret keys (server). */
export const TURNSTILE_TEST_SECRET_KEYS = {
  /** Always passes. The documented local value in `.dev.vars.example`. */
  pass: "1x0000000000000000000000000000000AA",
  /** Always fails. */
  fail: "2x0000000000000000000000000000000AA",
  /** Always fails with `timeout-or-duplicate` (token already spent). */
  spent: "3x0000000000000000000000000000000AA",
} as const;

/** Token produced by test sitekeys; only test secret keys accept it. */
export const TURNSTILE_DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

/**
 * Whether `key` has the shape of a Turnstile test key (`<digit>x` followed by zeros and a two-letter
 * suffix). Broader than the published list on purpose, so a future test key is refused in production too.
 */
export function isTurnstileTestKey(key: string): boolean {
  return /^[0-9]x0{20,}[A-Z]{2}$/.test(key.trim());
}
