/**
 * Pre-deploy guard of `.github/workflows/deploy.yml` (I-28). Reads the dispatch inputs from the environment,
 * prints the decision without any values (also to the job summary when run in Actions) and exits with 1 when
 * the deploy must not run. Rules: `scripts/deploy-guard-rules.ts`.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkDeployRequest } from "./deploy-guard-rules.ts";

const root = resolve(import.meta.dirname, "..");
const env = (name: string) => process.env[name] ?? "";

const decision = checkDeployRequest({
  ref: env("GITHUB_REF"),
  emergencyStop: env("DEPLOY_EMERGENCY_STOP"),
  confirmation: env("DEPLOY_CONFIRM_OPEN"),
  siteKey: env("VITE_TURNSTILE_SITE_KEY"),
  wranglerText: readFileSync(resolve(root, "wrangler.jsonc"), "utf8"),
  cloudflareEnv: env("CLOUDFLARE_ENV"),
  ...(process.env.DEPLOY_LIVE_EMERGENCY_STOP !== undefined
    ? { liveEmergencyStop: env("DEPLOY_LIVE_EMERGENCY_STOP") }
    : {}),
  liftLiveStop: env("DEPLOY_LIFT_LIVE_STOP") === "true",
});

const lines = [
  ...decision.errors.map((error) => `REFUSED: ${error}`),
  ...decision.notes.map((note) => `NOTE: ${note}`),
  decision.ok ? "deploy-guard: ok" : "deploy-guard: refused",
];
for (const line of lines) console.log(line);
const summary = env("GITHUB_STEP_SUMMARY");
if (summary)
  appendFileSync(summary, `### Deploy guard\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\n`);
process.exitCode = decision.ok ? 0 : 1;
