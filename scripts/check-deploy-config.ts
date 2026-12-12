/**
 * `pnpm check:deploy`: static deployment-misconfiguration check (I-27). Reads `wrangler.jsonc`,
 * `.dev.vars.example` and the list of git-tracked files, prints findings without any values, and exits
 * with 1 when an error is found. It never contacts Cloudflare and never reads `.dev.vars`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkDeployConfig } from "./deploy-config-rules.ts";

const root = resolve(import.meta.dirname, "..");
const read = (name: string) => {
  const path = resolve(root, name);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

const trackedFiles = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter((path) => path !== "");

const findings = checkDeployConfig({
  wranglerText: read("wrangler.jsonc") ?? "",
  devVarsExampleText: read(".dev.vars.example"),
  trackedFiles,
});

for (const finding of findings) {
  console.log(`${finding.severity.toUpperCase()} [${finding.id}] ${finding.message}`);
}
const errors = findings.filter((finding) => finding.severity === "error").length;
const warnings = findings.length - errors;
console.log(`check:deploy: ${errors} error(s), ${warnings} warning(s)`);
process.exitCode = errors > 0 ? 1 : 0;
