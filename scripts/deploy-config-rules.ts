/**
 * Static checks for deployment misconfiguration (I-27), used by `pnpm check:deploy` and by the
 * deploy / security-review Agent Skills (`.claude/skills`). Pure: the caller reads the files.
 *
 * Findings name the setting and the file, never a value: the output may end up in a terminal log,
 * a CI log or a chat, and a value that looks like a secret must not be echoed anywhere.
 *
 * No imports, so Node can run the CLI (`scripts/check-deploy-config.ts`) directly with type stripping.
 */

export type Severity = "error" | "warning";

export interface Finding {
  readonly id: string;
  readonly severity: Severity;
  readonly message: string;
}

export interface DeployConfigInput {
  /** Contents of `wrangler.jsonc`. */
  readonly wranglerText: string;
  /** Contents of `.dev.vars.example`, or `null` when the file does not exist. */
  readonly devVarsExampleText: string | null;
  /** Paths tracked by git (`git ls-files`), relative to the repository root. */
  readonly trackedFiles: readonly string[];
}

/** Secrets the Worker needs; their values only ever come from `.dev.vars` or `wrangler secret`. */
export const REQUIRED_SECRETS = [
  "SESSION_SECRET",
  "TURNSTILE_SECRET_KEY",
  "PASSPORT_STAMP_SECRET",
] as const;

/**
 * Allowed values of the emergency stop var (`src/server/security/emergency-stop.ts`) and of the Passport
 * stop var (`src/server/passport/switch.ts`).
 */
const EMERGENCY_STOP_VALUES = new Set(["on", "off"]);

/** Var names that look like credentials and therefore must never be plain `vars`. */
const SECRET_LIKE_NAME = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|_KEY$)/i;

/**
 * Same shape check as `isTurnstileTestKey` in `src/shared/turnstile` (kept in sync by a unit test):
 * Cloudflare's published Turnstile test keys are the only non-empty values `.dev.vars.example` may hold.
 */
export function looksLikeTurnstileTestKey(value: string): boolean {
  return /^[0-9]x0{20,}[A-Z]{2}$/.test(value.trim());
}

/** Files that hold local secrets or Cloudflare state and must stay untracked. */
export function isSecretBearingPath(path: string): boolean {
  const name = path.split("/").pop() ?? path;
  if (name === ".dev.vars.example" || name === ".env.example") return false;
  if (name === ".dev.vars" || name.startsWith(".dev.vars.")) return true;
  if (name === ".env" || name.startsWith(".env.")) return true;
  if (/\.(pem|key|p12|pfx)$/i.test(name)) return true;
  return path.split("/").some((part) => part === ".wrangler" || part === ".cloudflare");
}

/**
 * Parses JSON with comments and trailing commas (the subset `wrangler.jsonc` uses). Comment markers
 * inside strings are left alone.
 */
export function parseJsonc(text: string): unknown {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) throw new SyntaxError("Unterminated block comment");
      i = end + 2;
    } else {
      // A trailing comma before a closing bracket: drop it (strings were copied above, so the
      // comma found here is never inside one).
      if (ch === "}" || ch === "]") out = out.replace(/,(\s*)$/, "$1");
      out += ch;
      i++;
    }
  }
  return JSON.parse(out);
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The top-level config plus every `env.<name>` block, labelled for messages. */
function scopes(config: Json): { label: string; block: Json }[] {
  const result = [{ label: "top level", block: config }];
  if (isObject(config.env)) {
    for (const [name, block] of Object.entries(config.env)) {
      if (isObject(block)) result.push({ label: `env "${name}"`, block });
    }
  }
  return result;
}

function checkWrangler(config: Json): Finding[] {
  const findings: Finding[] = [];
  const add = (id: string, severity: Severity, message: string) =>
    findings.push({ id, severity, message });

  for (const { label, block } of scopes(config)) {
    if ("account_id" in block) {
      add(
        "account-id-committed",
        "error",
        `wrangler.jsonc (${label}) sets account_id. The repository is public: pass the account via ` +
          "CLOUDFLARE_ACCOUNT_ID or `wrangler login` instead of committing it.",
      );
    }
    if ("route" in block || "routes" in block) {
      add(
        "routes-committed",
        "warning",
        `wrangler.jsonc (${label}) sets route(s). Custom domains are environment identifiers: confirm ` +
          "with the operator that this hostname may be public before committing or deploying it.",
      );
    }

    // `vars` is not inherited by environments, so every scope that is deployed needs its own.
    const vars = isObject(block.vars) ? block.vars : {};
    for (const name of Object.keys(vars)) {
      if (SECRET_LIKE_NAME.test(name) || (REQUIRED_SECRETS as readonly string[]).includes(name)) {
        add(
          "secret-in-vars",
          "error",
          `wrangler.jsonc (${label}) declares ${name} under "vars", which is committed and shown in ` +
            "the dashboard. Use `wrangler secret put` (deployed) or `.dev.vars` (local) instead.",
        );
      }
    }
    // The top level defaults to a public workers.dev URL; an environment does so when it opts in.
    const publicWorkersDev =
      label === "top level" ? block.workers_dev !== false : block.workers_dev === true;
    if (publicWorkersDev) {
      add(
        "workers-dev-public",
        "warning",
        `workers_dev is ${label === "top level" ? "not false" : "true"} (${label}): a deploy is ` +
          "reachable on a public workers.dev URL. Confirm the exposure with the operator, or " +
          "restrict access (I-32), before deploying.",
      );
    }

    const stop = vars.EMERGENCY_STOP;
    if (typeof stop !== "string" || !EMERGENCY_STOP_VALUES.has(stop)) {
      add(
        "emergency-stop-invalid",
        "error",
        `wrangler.jsonc (${label}) must set vars.EMERGENCY_STOP to "on" or "off" explicitly ` +
          '(docs/protocol.md §9). Unset runs the service; any other value stops it ("fail closed").',
      );
    }

    const databases = Array.isArray(block.d1_databases) ? block.d1_databases : [];
    for (const database of databases) {
      if (isObject(database) && ("database_id" in database || "preview_database_id" in database)) {
        add(
          "d1-database-id-committed",
          "error",
          `wrangler.jsonc (${label}) sets a D1 database_id. Database ids are environment identifiers ` +
            "and the repository is public: bind the database by database_name (docs/deployment.md).",
        );
      }
    }

    const passportStop = vars.PASSPORT_STOP;
    if (
      passportStop !== undefined &&
      (typeof passportStop !== "string" || !EMERGENCY_STOP_VALUES.has(passportStop))
    ) {
      add(
        "passport-stop-invalid",
        "error",
        `wrangler.jsonc (${label}) must set vars.PASSPORT_STOP to "on" or "off" when it sets it ` +
          '(docs/operations.md). Unset runs POP Passport; any other value stops it ("fail closed").',
      );
    }

    const translationStop = vars.TRANSLATION_STOP;
    if (
      translationStop !== undefined &&
      (typeof translationStop !== "string" || !EMERGENCY_STOP_VALUES.has(translationStop))
    ) {
      add(
        "translation-stop-invalid",
        "error",
        `wrangler.jsonc (${label}) must set vars.TRANSLATION_STOP to "on" or "off" when it sets it ` +
          '(docs/operations.md). Unset runs the server translation path; any other value stops it ("fail closed").',
      );
    }
  }

  const secrets = isObject(config.secrets) ? config.secrets : {};
  const required = Array.isArray(secrets.required) ? secrets.required : [];
  for (const name of REQUIRED_SECRETS) {
    if (!required.includes(name)) {
      add(
        "secret-not-required",
        "error",
        `wrangler.jsonc secrets.required must list ${name}, so a deployment without it is caught ` +
          "and the value is never expected in vars.",
      );
    }
  }

  return findings;
}

/**
 * The value of a `NAME=value` line: quotes removed, or else a trailing ` # comment` removed, so
 * `SESSION_SECRET= # fill me` counts as empty.
 */
function assignedValue(rest: string): string {
  const value = rest.trim();
  const quoted = /^(["'])(.*?)\1/.exec(value);
  if (quoted) return quoted[2] ?? "";
  return value.replace(/(^|\s)#.*$/, "").trim();
}

function checkDevVarsExample(text: string): Finding[] {
  const findings: Finding[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    // Commented-out assignments (`#SESSION_SECRET=...`) are committed too, so they get the same check.
    // Other comment lines are prose and are skipped.
    const commented = /^#\s*([A-Z][A-Z0-9_]*)\s*=(.*)$/.exec(line);
    let name: string;
    let rest: string;
    if (commented) {
      name = commented[1] ?? "";
      rest = commented[2] ?? "";
    } else {
      if (line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      name = line.slice(0, eq).trim();
      rest = line.slice(eq + 1);
    }
    const value = assignedValue(rest);
    if (value !== "" && !looksLikeTurnstileTestKey(value)) {
      findings.push({
        id: "example-has-value",
        severity: "error",
        message:
          `.dev.vars.example gives ${name} a value${commented ? " (in a comment)" : ""}. The example ` +
          "is committed: leave secrets empty (only Cloudflare's published Turnstile test keys are allowed).",
      });
    }
  }
  return findings;
}

/** Runs every check. Errors block a deploy; warnings need the operator's explicit confirmation. */
export function checkDeployConfig(input: DeployConfigInput): Finding[] {
  const findings: Finding[] = [];

  let config: unknown;
  try {
    config = parseJsonc(input.wranglerText);
  } catch {
    config = undefined;
  }
  if (isObject(config)) {
    findings.push(...checkWrangler(config));
  } else {
    findings.push({
      id: "wrangler-unreadable",
      severity: "error",
      message: "wrangler.jsonc could not be parsed as a JSON object.",
    });
  }

  if (input.devVarsExampleText === null) {
    findings.push({
      id: "example-missing",
      severity: "warning",
      message: ".dev.vars.example is missing; contributors have no safe template for .dev.vars.",
    });
  } else {
    findings.push(...checkDevVarsExample(input.devVarsExampleText));
  }

  for (const path of input.trackedFiles) {
    if (isSecretBearingPath(path)) {
      findings.push({
        id: "secret-file-tracked",
        severity: "error",
        message:
          `${path} is tracked by git. Remove it from the index, treat any value it held as leaked ` +
          "and rotate it (privately, see .claude/skills/security-review).",
      });
    }
  }
  return findings;
}
