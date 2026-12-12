/**
 * Checks of the production bundle that the deploy workflow ships (I-28): the same properties
 * tests/integration/routing/turnstile-build.test.ts proves for a build without a sitekey, applied to the exact
 * `dist` that is uploaded and deployed. Pure; the CLI (`scripts/check-dist.ts`) reads the files.
 * Messages never contain the sitekey or file contents.
 */

import { looksLikeTurnstileTestKey } from "./deploy-config-rules.ts";

export interface DistInput {
  /** The Worker bundle (`dist/chatpop/index.js`), or `null` when missing. */
  readonly workerBundle: string | null;
  /** All JavaScript of the SPA (`dist/client/assets/*.js`), concatenated. */
  readonly clientJs: string;
  /** `dist/chatpop/wrangler.json`, or `null` when missing. */
  readonly workerConfig: string | null;
  /** `.wrangler/deploy/config.json`, or `null` when missing. */
  readonly deployRedirect: string | null;
  /** The sitekey the build was given (empty when none). */
  readonly siteKey: string;
}

const TEST_KEY_IN_TEXT = /\b[0-9]x0{20,}[A-Z]{2}\b/;

export function checkDist(input: DistInput): string[] {
  const errors: string[] = [];
  const worker = input.workerBundle;
  if (worker === null) {
    errors.push("dist/chatpop/index.js is missing.");
  } else {
    if (!worker.includes("challenges.cloudflare.com/turnstile/v0/siteverify")) {
      errors.push("The Worker bundle does not call Turnstile Siteverify.");
    }
    if (/isLoopbackHost|isTestSecretAllowed/.test(worker)) {
      errors.push("The Worker bundle still contains the development-only test-key exception.");
    }
  }
  if (!input.clientJs.includes("challenges.cloudflare.com/turnstile/v0/api.js?render=explicit")) {
    errors.push("The SPA bundle does not load the Turnstile script.");
  }
  if (TEST_KEY_IN_TEXT.test(input.clientJs)) {
    errors.push("The SPA bundle contains a Turnstile test key.");
  }
  const siteKey = input.siteKey.trim();
  if (siteKey && !looksLikeTurnstileTestKey(siteKey) && !input.clientJs.includes(siteKey)) {
    errors.push("The SPA bundle does not contain the configured sitekey.");
  }
  if (input.workerConfig === null) {
    errors.push("dist/chatpop/wrangler.json is missing.");
  } else {
    try {
      const config = JSON.parse(input.workerConfig) as Record<string, unknown>;
      if ("account_id" in config) errors.push("dist/chatpop/wrangler.json sets account_id.");
    } catch {
      errors.push("dist/chatpop/wrangler.json is not valid JSON.");
    }
  }
  try {
    const redirect = JSON.parse(input.deployRedirect ?? "") as { configPath?: unknown };
    if (redirect.configPath !== "../../dist/chatpop/wrangler.json") {
      errors.push(".wrangler/deploy/config.json does not point to dist/chatpop/wrangler.json.");
    }
  } catch {
    errors.push(".wrangler/deploy/config.json is missing or not valid JSON.");
  }
  return errors;
}
