/**
 * `node scripts/check-dist.ts`: checks the production build in `dist` before the deploy workflow packs it
 * (I-28, rules in `scripts/check-dist-rules.ts`). Prints problems without values; exits 1 on any.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkDist } from "./check-dist-rules.ts";

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => {
  const full = join(root, path);
  return existsSync(full) ? readFileSync(full, "utf8") : null;
};
const assets = join(root, "dist/client/assets");
const clientJs = existsSync(assets)
  ? readdirSync(assets)
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(join(assets, name), "utf8"))
      .join("\n")
  : "";

const errors = checkDist({
  workerBundle: read("dist/chatpop/index.js"),
  clientJs,
  workerConfig: read("dist/chatpop/wrangler.json"),
  deployRedirect: read(".wrangler/deploy/config.json"),
  siteKey: process.env.VITE_TURNSTILE_SITE_KEY ?? "",
});
for (const error of errors) console.log(`DIST: ${error}`);
console.log(errors.length === 0 ? "check-dist: ok" : `check-dist: ${errors.length} problem(s)`);
process.exitCode = errors.length === 0 ? 0 : 1;
