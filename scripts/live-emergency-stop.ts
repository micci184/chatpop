/**
 * Prints the live deployment's `EMERGENCY_STOP` as one word (`on`, `off` or `unknown`) and writes it to
 * `$GITHUB_OUTPUT` as `live`. Used by `.github/workflows/deploy.yml` before deploying (I-28). Wrangler's output is
 * captured and never printed: it names accounts, hosts and ids. Needs the deploy credentials in the environment.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import {
  deployedVersionIds,
  type LiveEmergencyStop,
  liveEmergencyStop,
  versionEmergencyStop,
} from "./live-emergency-stop-rules.ts";

function wranglerJson(args: string[]): unknown {
  const output = execFileSync("pnpm", ["exec", "wrangler", ...args, "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  return JSON.parse(output);
}

function read(): LiveEmergencyStop {
  let status: unknown;
  try {
    status = wranglerJson(["deployments", "status"]);
  } catch {
    return "unknown";
  }
  const ids = deployedVersionIds(status);
  // No version found (nothing deployed yet, or an output shape this parser does not know): fail closed.
  if (ids.length === 0) return "unknown";
  try {
    return liveEmergencyStop(
      ids.map((id) => versionEmergencyStop(wranglerJson(["versions", "view", id]))),
    );
  } catch {
    return "unknown";
  }
}

const live = read();
console.log(`live EMERGENCY_STOP: ${live}`);
const output = process.env.GITHUB_OUTPUT;
if (output) appendFileSync(output, `live=${live}\n`);
