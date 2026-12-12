/**
 * Guard for the manual deploy workflow (I-28, `.github/workflows/deploy.yml`): decides whether a dispatched
 * deploy may run, before anything is built or sent to Cloudflare. Pure, so it is unit-tested; the CLI
 * (`scripts/deploy-guard.ts`) reads the inputs from the environment.
 *
 * It mirrors the deploy skill (`.claude/skills/deploy`) and docs/operations.md §1:
 * - only `main` is deployed;
 * - `EMERGENCY_STOP` is always passed explicitly with `--var`, so a deploy never falls back to whatever value
 *   the committed config holds by accident;
 * - `off` (serving users) needs a typed confirmation, and is refused while the committed config holds `on`
 *   (a durable stop is lifted by reverting that commit first, operations.md §1 "Turn it off");
 * - serving users needs a real Turnstile sitekey in the build.
 *
 * Messages never contain values (the sitekey, the ref name of another branch, the typed text).
 */

import { looksLikeTurnstileTestKey, parseJsonc } from "./deploy-config-rules.ts";

/** The exact text the operator types to deploy with the service open. */
export const OPEN_CONFIRMATION = "open the service";

export const DEPLOY_REF = "refs/heads/main";

export interface DeployRequest {
  /** `github.ref` of the run. */
  readonly ref: string;
  /** The `emergency_stop` input: `on` or `off`. */
  readonly emergencyStop: string;
  /** The `confirm_open` input. */
  readonly confirmation: string;
  /** `VITE_TURNSTILE_SITE_KEY` the build will use (empty when unset). */
  readonly siteKey: string;
  /** Contents of the committed `wrangler.jsonc`. */
  readonly wranglerText: string;
  /** `CLOUDFLARE_ENV` of the build, empty for the top-level Worker. */
  readonly cloudflareEnv: string;
  /**
   * The early run in the workflow's `verify` job cannot see the environment's sitekey; the deploy job runs the
   * guard again with it.
   */
  readonly skipSiteKey?: boolean;
}

export interface DeployDecision {
  readonly ok: boolean;
  /** Reasons to refuse; empty when `ok`. */
  readonly errors: readonly string[];
  /** Things the run summary should say, without values. */
  readonly notes: readonly string[];
}

/** `vars.EMERGENCY_STOP` of the scope being deployed, or `undefined` when it is not a string. */
export function committedEmergencyStop(wranglerText: string, cloudflareEnv: string): unknown {
  const config = parseJsonc(wranglerText) as Record<string, unknown>;
  const envs = (config.env ?? {}) as Record<string, Record<string, unknown>>;
  const scope = cloudflareEnv ? envs[cloudflareEnv] : config;
  const vars = (scope?.vars ?? {}) as Record<string, unknown>;
  return vars.EMERGENCY_STOP;
}

export function checkDeployRequest(request: DeployRequest): DeployDecision {
  const errors: string[] = [];
  const notes: string[] = [];

  if (request.ref !== DEPLOY_REF) {
    errors.push("Only main is deployed: dispatch the workflow on the main branch.");
  }

  let committed: unknown;
  try {
    committed = committedEmergencyStop(request.wranglerText, request.cloudflareEnv);
  } catch {
    errors.push("wrangler.jsonc could not be read.");
  }
  if (request.cloudflareEnv && committed === undefined && errors.length === 0) {
    errors.push(
      "The selected Cloudflare environment has no vars.EMERGENCY_STOP in wrangler.jsonc (run pnpm check:deploy).",
    );
  }

  const stop = request.emergencyStop;
  if (stop === "on") {
    notes.push("EMERGENCY_STOP=on: the deployed service refuses sessions and connections.");
    if (committed === "off") {
      notes.push(
        "The committed config says off; this deploy keeps the service stopped with --var EMERGENCY_STOP:on.",
      );
    }
    if (!request.skipSiteKey && !request.siteKey.trim()) {
      notes.push(
        "No Turnstile sitekey is set: fine while stopped, required before deploying with the service open.",
      );
    }
  } else if (stop === "off") {
    if (request.confirmation.trim() !== OPEN_CONFIRMATION) {
      errors.push(
        `Deploying with the service open needs the confirm_open input set to exactly "${OPEN_CONFIRMATION}" ` +
          "and the operator's publication approval (deploy skill rule 6).",
      );
    }
    if (committed !== "off") {
      errors.push(
        "The committed config does not say EMERGENCY_STOP off (a durable stop is in place). Lift it by " +
          "merging the revert first (docs/operations.md §1, Turn it off).",
      );
    }
    const siteKey = request.siteKey.trim();
    if (!request.skipSiteKey && (!siteKey || looksLikeTurnstileTestKey(siteKey))) {
      errors.push(
        "The service cannot open without a real Turnstile sitekey: set the environment variable " +
          "TURNSTILE_SITE_KEY (not a test key).",
      );
    }
    if (errors.length === 0) notes.push("EMERGENCY_STOP=off: the deployed service accepts users.");
  } else {
    errors.push('The emergency_stop input must be "on" or "off".');
  }

  return { ok: errors.length === 0, errors, notes };
}
