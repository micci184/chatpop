// The Agent Skills (I-26) must match the repository. Every skill in `.claude/skills/<name>/SKILL.md` is
// checked against the real files, modules, routes, scripts and schemas it names, and against the safety
// rules: no Cloudflare account commands except as prohibitions, and nothing that prints local secrets.
//
// `skillProblems` returns every mismatch as a readable string; the last block feeds it broken skill text
// to show each rule actually fires.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as brandingModule from "../../src/config/branding";
import * as documentHeadModule from "../../src/config/document-head";
import * as limitsModule from "../../src/config/limits";
import * as passportModule from "../../src/config/passport";
import * as themeModule from "../../src/config/theme";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

// ---------------------------------------------------------------------------------------------------------
// Repository facts

/** Git-ignored or generated paths: not part of a fresh clone, so the skills cannot rely on them. */
const IGNORED = new Set([
  "node_modules",
  ".git",
  "dist",
  ".wrangler",
  ".dev.vars",
  "coverage",
  "test-results",
  "playwright-report",
  ".claude/worktrees",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (IGNORED.has(path) || entry.name === ".DS_Store") continue;
    out.push(entry.isDirectory() ? `${path}/` : path);
    if (entry.isDirectory()) walk(path, out);
  }
  return out;
}

/** Every file (`a/b.ts`) and folder (`a/`) of a fresh clone, dotfiles included. */
const REPO = walk("");
const REPO_SET = new Set(REPO);
const ROOT_ENTRIES = new Set(
  REPO.filter((p) => !p.slice(0, -1).includes("/")).map((p) => p.replace(/\/$/, "")),
);

/**
 * Paths that do not exist in a clone but that a skill creates. Each maps to the command that must appear
 * in the skill naming it.
 */
const CREATED_BY_SKILL: Record<string, string> = {
  ".dev.vars": "cp .dev.vars.example .dev.vars",
  ".dev.vars.bak": "sed -i.bak",
  "public/assets/themes": "mkdir -p public/assets/themes",
};

/**
 * Git-ignored local files a skill may name without creating them: the deploy and security-review skills
 * (I-27) only warn about them (never print, never commit). Every other skill must create what it names.
 */
const NAMED_LOCAL_FILES: Record<string, Set<string>> = {
  deploy: new Set([".dev.vars", ".env.production.local"]),
  "security-review": new Set([".dev.vars"]),
};

const packageJson = JSON.parse(read("package.json")) as {
  scripts: Record<string, string>;
  engines: { node: string };
  packageManager: string;
};
const wranglerConfig = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as {
  secrets: { required: string[] };
  vars: Record<string, string>;
};
const REQUIRED_SECRETS = wranglerConfig.secrets.required;
const CONFIG_SOURCES = ["branding", "document-head", "limits", "theme", "validation"]
  .map((name) => read(`src/config/${name}.ts`))
  .join("\n");
const VITE_CONFIG = read("vite.config.ts");

/** Exports of the config modules, plus the keys an agent edits (`BRANDING.logo`, `taglineJa`, …). */
const SCOPES: Record<string, unknown>[] = [
  { ...brandingModule, ...documentHeadModule, ...limitsModule, ...passportModule, ...themeModule },
  brandingModule.BRANDING,
  themeModule.THEME,
  limitsModule.LIMITS,
  packageJson,
  wranglerConfig,
  wranglerConfig.vars,
  Object.fromEntries(REQUIRED_SECRETS.map((key) => [key, true])),
];

/**
 * Words in code spans that are not repository identifiers: SVG / HTML / DOM vocabulary, the public
 * `workers.dev` domain and Wrangler's own environment variables.
 */
const NOT_IDENTIFIERS = new Set([
  "viewBox",
  "innerHTML",
  "dangerouslySetInnerHTML",
  "workers.dev",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
]);

/** Words of the app's source, for identifiers outside src/config (`sessionId`, `errorCategory`, …). */
const SOURCE_WORDS = new Set(
  REPO.filter(
    (path) =>
      path.startsWith("src/") &&
      /\.tsx?$/.test(path) &&
      !path.endsWith("worker-configuration.d.ts"),
  ).flatMap((path) => read(path).match(/\b\w+\b/g) ?? []),
);

/** `pnpm` built-ins the skills may use besides package.json scripts. */
const PNPM_BUILTINS = new Set(["install", "--version"]);

/** The only `wrangler` subcommands a skill may tell an agent to run: local type generation and dev. */
const WRANGLER_ALLOWED = new Set(["types", "dev"]);

/**
 * The deploy skill (I-27) is the one skill that touches a Cloudflare account. It may name these
 * subcommands, and only behind its approval gate (checked in `checkCloudflare`).
 */
const WRANGLER_DEPLOY_ALLOWED = new Set([
  ...WRANGLER_ALLOWED,
  "login",
  "whoami",
  "secret",
  "deploy",
  "versions",
  "deployments",
  "rollback",
  "delete",
  "tail",
  // The POP Passport backup database (PASS-03): create, apply migrations, delete.
  "d1",
]);
const APPROVAL_GATE = "**Approval gate.** Before each command that changes Cloudflare state";

// ---------------------------------------------------------------------------------------------------------
// Skill parsing

interface Skill {
  name: string;
  text: string;
  /** Lines inside fenced code blocks. */
  codeLines: string[];
  /** Inline code spans outside fenced blocks. */
  spans: string[];
}

function parseSkill(name: string, text: string): Skill {
  const codeLines: string[] = [];
  const prose: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    else (fenced ? codeLines : prose).push(line);
  }
  const spans = [...prose.join("\n").matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? "");
  return { name, text, codeLines, spans };
}

const SKILLS = readdirSync(join(ROOT, ".claude/skills"))
  .filter((name) => existsSync(join(ROOT, ".claude/skills", name, "SKILL.md")))
  .map((name) => parseSkill(name, read(`.claude/skills/${name}/SKILL.md`)));

/** Splits a shell line at unquoted `&&`, `||`, `;`, `|`, `$(`, braces and parentheses. */
function splitShell(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const char = line[i] ?? "";
    if (quote) {
      if (char === quote) quote = null;
      current += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      current += char;
    } else if (char === "#" && /\s/.test(line[i - 1] ?? " ")) {
      break; // comment
    } else if (/[;|&{}()]/.test(char) || (char === "$" && line[i + 1] === "(")) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Shell commands in the skill: fenced lines and inline spans of more than one word. */
function commands(skill: Skill): string[] {
  return [...skill.codeLines, ...skill.spans.filter((span) => /\S\s+\S/.test(span))].flatMap(
    splitShell,
  );
}

/** A line that tells the agent not to do something. */
const FORBIDS = /^\s*(?:[-*]\s+|\|\s*)?(?:Do not|Don't|Never)\b/i;

// ---------------------------------------------------------------------------------------------------------
// Checks

function globToRegExp(glob: string): RegExp {
  const pattern = glob
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]+");
  return new RegExp(`^${pattern}$`);
}

const FILE_EXTENSIONS = new Set([
  "svg",
  "png",
  "ico",
  "webp",
  "css",
  "ts",
  "tsx",
  "md",
  "json",
  "html",
]);

/** Repository paths in the skill: words whose first segment is a top-level entry, and `/assets/…` URLs. */
function pathTokens(skill: Skill): string[] {
  const words = [...skill.spans, ...skill.codeLines.flatMap((line) => line.split(/[\s=]+/))]
    .map((word) => word.replace(/^["']|["'),:.]+$/g, ""))
    .filter((word) => word && !word.includes(" "));
  return words
    .map((word) => (word.startsWith("/assets/") ? `public${word}` : word))
    .filter(
      (word) =>
        ROOT_ENTRIES.has(word.split("/")[0] ?? "") ||
        word in CREATED_BY_SKILL ||
        // dotfiles such as `.nvmrc`, but not bare extensions such as `.svg`
        (/^\.[\w-]+(?:\.[\w-]+)*$/.test(word) && !FILE_EXTENSIONS.has(word.slice(1))),
    );
}

function checkPath(skill: Skill, path: string): string | null {
  if (NAMED_LOCAL_FILES[skill.name]?.has(path)) return null;
  const created = (dir: string) => {
    const command = CREATED_BY_SKILL[dir.replace(/\/$/, "")];
    return command !== undefined && skill.text.includes(command);
  };
  const exists = (p: string) =>
    REPO_SET.has(p) || REPO_SET.has(`${p.replace(/\/$/, "")}/`) || created(p);

  if (path.includes("<")) {
    // A placeholder such as `public/assets/<file>`: the folder it goes into must exist (or be created).
    const parent = path.slice(0, path.indexOf("<")).replace(/\/[^/]*$/, "");
    return exists(parent) ? null : `${path}: folder ${parent}/ does not exist`;
  }
  if (path.includes("*")) {
    const pattern = globToRegExp(path);
    return REPO.some((file) => pattern.test(file)) ? null : `${path}: matches no file`;
  }
  return exists(path) ? null : `${path}: does not exist`;
}

function resolveIdentifier(token: string): boolean {
  if (/^\w+$/.test(token) && SOURCE_WORDS.has(token)) return true;
  const parts = token.replace(/\(\.\.\.\)$/, "").split(".");
  return SCOPES.some((scope) => {
    let value: unknown = scope;
    for (const part of parts) {
      if (value === null || (typeof value !== "object" && typeof value !== "function"))
        return false;
      if (!(part in (value as object))) return false;
      value = (value as Record<string, unknown>)[part];
    }
    return true;
  });
}

/** Code spans that name a repository identifier: `THEME.stylesheet`, `documentTitle(...)`, `LimitsSchema`. */
function identifierTokens(skill: Skill): string[] {
  return skill.spans.filter(
    (span) =>
      /^[A-Za-z_]\w*(?:\.\w+)*(?:\(\.\.\.\))?$/.test(span) &&
      /[A-Z.]/.test(span.replace(/\(\.\.\.\)$/, "")) &&
      !NOT_IDENTIFIERS.has(span) &&
      !ROOT_ENTRIES.has(span.split("/")[0] ?? "") &&
      !/^\.?[\w-]+\.(?:html|json|jsonc|md|ts|css|svg|example)$/.test(span),
  );
}

/**
 * `/api/<segment>…`: the API app (`src/server/app.ts`, base path `/api`) must define `<segment>`. Read from
 * the source because the app's Worker types do not load in this Node-typed test.
 */
const API_SOURCE = read("src/server/app.ts");
const API_SEGMENTS = API_SOURCE.includes('basePath("/api")')
  ? new Set(
      [...API_SOURCE.matchAll(/\bapp\.(?:get|post|put|delete|all|route)\("\/([\w-]+)"/g)].map(
        (m) => m[1],
      ),
    )
  : new Set<string>();

function checkRoute(path: string): string | null {
  const segment = path.split("/")[2] ?? "";
  return API_SEGMENTS.has(segment) ? null : `${path}: no such API route`;
}

/** "`name` ≤ 32" and "`tagline` / `taglineJa` ≤ 80": compared with `BrandingSchema` maximum lengths. */
function checkTextLimits(skill: Skill): string[] {
  const problems: string[] = [];
  const shape = brandingModule.BrandingSchema.shape as Record<
    string,
    { maxLength?: number | null }
  >;
  for (const match of skill.text.matchAll(/((?:`\w+`\s*(?:\/|,|or)?\s*)+)≤\s*(\d+)/g)) {
    const max = Number(match[2]);
    for (const [, field] of (match[1] ?? "").matchAll(/`(\w+)`/g)) {
      const actual = field ? shape[field]?.maxLength : undefined;
      if (actual !== max)
        problems.push(`${field} ≤ ${max}: BrandingSchema allows ${actual ?? "no such field"}`);
    }
  }
  return problems;
}

/** "Node.js >= 22.19" / "# >= 22.19" next to `node --version`: compared with package.json engines. */
function checkNodeVersion(skill: Skill): string[] {
  const required = packageJson.engines.node.replace(/^>=\s*/, "").replace(/\.0$/, "");
  return [...skill.text.matchAll(/node[^\n]*?>=\s*([\d.]+)/gi)]
    .map((match) => match[1] ?? "")
    .filter((version) => version.replace(/\.0$/, "") !== required)
    .map(
      (version) =>
        `Node.js >= ${version}: package.json engines require ${packageJson.engines.node}`,
    );
}

function checkCommands(skill: Skill): string[] {
  const problems: string[] = [];
  for (const command of commands(skill)) {
    const words = command.split(/\s+/);
    if (words[0] === "npx") problems.push(`${command}: use pnpm exec, not npx`);
    if (words[0] !== "pnpm" || words.length < 2) continue;
    const sub = words[1] ?? "";
    // `pnpm <bin>` runs an installed binary when no script has that name (`pnpm wrangler …`).
    if (!(sub in packageJson.scripts) && existsSync(join(ROOT, "node_modules/.bin", sub))) continue;
    if (sub === "exec") {
      const bin = words[2] ?? "";
      if (!existsSync(join(ROOT, "node_modules/.bin", bin)))
        problems.push(`${command}: no ${bin} binary`);
    } else if (!(sub in packageJson.scripts) && !PNPM_BUILTINS.has(sub)) {
      problems.push(`${command}: no such pnpm script`);
    }
  }
  return problems;
}

function checkCloudflare(skill: Skill): string[] {
  const deploy = skill.name === "deploy";
  const allowed = deploy ? WRANGLER_DEPLOY_ALLOWED : WRANGLER_ALLOWED;
  const gate =
    deploy && !skill.text.includes(APPROVAL_GATE) ? ["deploy: approval gate missing"] : [];
  return gate.concat(
    skill.text
      .split("\n")
      .filter((line) => !FORBIDS.test(line))
      .flatMap((line) => {
        const problems: string[] = [];
        for (const [, sub] of line.matchAll(/\bwrangler\s+([\w-]+)/g)) {
          if (!allowed.has(sub ?? ""))
            problems.push(`wrangler ${sub}: only allowed as a prohibition`);
        }
        // Only the deploy skill's D1 commands work on the account's database, which is what `--remote` does.
        const remoteAllowed = deploy && /\bwrangler\s+d1\b/.test(line);
        if (/\s--remote\b/.test(line) && !remoteAllowed) {
          problems.push(`${line.trim()}: --remote touches Cloudflare`);
        }
        return problems;
      }),
  );
}

/** `.dev.vars` as an argument, not `.dev.vars.example` or `.dev.vars.bak`. */
const DEV_VARS = /(?<![\w.])\.dev\.vars(?![\w.])/;
const DEV_VARS_SAFE = /^(?:grep -[cq]\b|test -f\b|cp\b|sed -i)/;

function checkSecrets(skill: Skill): string[] {
  const problems: string[] = [];
  for (const command of commands(skill)) {
    // Appending (`… >> .dev.vars`) writes to the file without showing it.
    const used = command.replace(/>>\s*\.dev\.vars\s*$/, "");
    if (DEV_VARS.test(used) && !DEV_VARS_SAFE.test(used))
      problems.push(`${command}: may print .dev.vars`);
    if (/\bprintenv\b|^env\b|^set$/.test(command))
      problems.push(`${command}: prints the environment`);
    if (/\becho\b.*\$\{?(?:s|SESSION_SECRET|TURNSTILE_SECRET_KEY)\b/.test(command)) {
      problems.push(`${command}: prints a secret`);
    }
  }
  if (/\b0x[0-9A-Za-z_-]{20,}\b|\b[0-9]x0{20,}[0-9A-Z]{2}\b/.test(skill.text)) {
    problems.push("contains a Turnstile key; refer to .dev.vars.example instead");
  }
  if (/SESSION_SECRET=[A-Za-z0-9+/]{8,}/.test(skill.text))
    problems.push("contains a SESSION_SECRET value");
  return problems;
}

function skillProblems(skill: Skill): string[] {
  const problems: string[] = [];
  const meta = /^---\nname: ([\w-]+)\ndescription: (.{40,})\n---\n/.exec(skill.text);
  if (meta?.[1] !== skill.name)
    problems.push("frontmatter: name must match the folder, with a description");

  for (const path of new Set(pathTokens(skill))) {
    const problem = checkPath(skill, path);
    if (problem) problems.push(problem);
  }
  for (const token of new Set(identifierTokens(skill))) {
    if (!resolveIdentifier(token)) problems.push(`${token}: not exported or configured`);
  }
  for (const route of new Set([...skill.text.matchAll(/\/api\/[\w/-]+/g)].map((m) => m[0]))) {
    const problem = checkRoute(route);
    if (problem) problems.push(problem);
  }
  for (const span of skill.spans) {
    if (/^Invalid [A-Z]+$/.test(span) && !CONFIG_SOURCES.includes(`${span} (`)) {
      problems.push(`${span}: no such validation error`);
    }
    if (
      /^chatpop:[\w-]+$/.test(span) &&
      !VITE_CONFIG.includes(`"${span}"`) &&
      !CONFIG_SOURCES.includes(span)
    ) {
      problems.push(`${span}: no such plugin or marker`);
    }
  }
  problems.push(
    ...checkTextLimits(skill),
    ...checkNodeVersion(skill),
    ...checkCommands(skill),
    ...checkCloudflare(skill),
    ...checkSecrets(skill),
  );
  if (!/explicit approval/.test(skill.text))
    problems.push("must say deploys need the operator's explicit approval");
  return problems;
}

// ---------------------------------------------------------------------------------------------------------

describe("Agent Skills", () => {
  it("are present", () => {
    expect(SKILLS.map((skill) => skill.name).sort()).toEqual(
      expect.arrayContaining(["customize", "setup"]),
    );
  });

  it.each(SKILLS.map((skill) => [skill.name, skill] as const))(
    "%s matches the repository",
    (_, skill) => {
      expect(skillProblems(skill)).toEqual([]);
    },
  );

  it("setup prepares exactly the secrets the Worker requires", () => {
    const setup = SKILLS.find((skill) => skill.name === "setup");
    const example = read(".dev.vars.example");
    expect(REQUIRED_SECRETS.length).toBeGreaterThan(0);
    for (const key of REQUIRED_SECRETS) {
      expect(setup?.text).toContain(`grep -c '^${key}=`);
      expect(example).toMatch(new RegExp(`^${key}=`, "m"));
    }
  });

  it("customize quotes every BrandingSchema text limit", () => {
    const customize = SKILLS.find((skill) => skill.name === "customize");
    for (const field of ["name", "tagline", "taglineJa", "description"]) {
      expect(customize?.text).toMatch(new RegExp(`\`${field}\`[^\\n]*≤`));
    }
  });
});

describe("skill checks catch drift and unsafe instructions", () => {
  const frontmatter =
    "---\nname: probe\ndescription: A probe skill used only to exercise the checks in this test.\n---\n";
  const probe = (body: string) =>
    skillProblems(
      parseSkill("probe", `${frontmatter}${body}\nDeploying needs explicit approval.\n`),
    );

  it("accepts a correct probe", () => {
    expect(
      probe(
        "Edit `src/config/branding.ts` (`BRANDING.logo`, `THEME.stylesheet`, `documentTitle(...)`), " +
          "`src/client/features/*/copy.ts`, `public/assets/<file>`, `.nvmrc`, `/api/health`.\n" +
          "`name` ≤ 32\n```bash\npnpm test\npnpm exec playwright --version\npnpm cf-typegen\n```\n",
      ),
    ).toEqual([]);
  });

  it.each([
    ["a renamed identifier", "`THEME.stylesheetPath`"],
    ["a renamed function", "`documentTitles(...)`"],
    ["a missing module export", "`BrandingSchemas`"],
    ["a renamed route", "`GET /api/healthz`"],
    ["a wrong text limit", "`name` ≤ 40"],
    ["a field without a limit", "`slogan` ≤ 80"],
    ["a wrong Node.js version", "Node.js >= 20.0"],
    ["a moved file", "`src/config/brand.ts`"],
    ["a glob matching nothing", "`src/client/features/*/strings.ts`"],
    ["a placeholder in a missing folder", "`public/branding/<file>.svg`"],
    ["a missing dotfile", "`.node-version`"],
    ["a missing pnpm script", "```bash\npnpm start\n```"],
    ["a missing binary", "```bash\npnpm exec playwrite test\n```"],
    ["npx", "```bash\nnpx wrangler types\n```"],
    ["wrangler deploy", "Run `wrangler deploy` when done."],
    ["wrangler versions upload", "```bash\npnpm exec wrangler versions upload\n```"],
    ["wrangler pages deploy", "```bash\nwrangler pages deploy dist\n```"],
    ["wrangler kv", "```bash\nwrangler kv namespace create X\n```"],
    ["wrangler r2", "```bash\nwrangler r2 bucket list\n```"],
    ["wrangler secret", "Then set it with `wrangler secret put SESSION_SECRET`."],
    ["wrangler dev --remote", "```bash\nwrangler dev --remote\n```"],
    ["cat .dev.vars", "```bash\ncat .dev.vars\n```"],
    ["grep printing .dev.vars", "```bash\ngrep SESSION_SECRET .dev.vars\n```"],
    ["source .dev.vars", "```bash\nsource .dev.vars && env\n```"],
    ["printenv", "```bash\nprintenv SESSION_SECRET\n```"],
    ["echo a secret", "```bash\necho $SESSION_SECRET\n```"],
    ["echo the generated value", '```bash\necho "$s"\n```'],
    ["a Turnstile test key", "TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA"],
    ["an invented validation error", "`Invalid THEME`"],
  ])("flags %s", (_, body) => {
    expect(probe(body)).not.toEqual([]);
  });

  it("allows Cloudflare commands only on lines that forbid them", () => {
    expect(
      probe("- Do not run `wrangler deploy`, `wrangler versions upload` or `wrangler kv`."),
    ).toEqual([]);
  });

  it("allows account commands only in the deploy skill, behind its approval gate", () => {
    const deployProbe = (body: string) =>
      skillProblems(
        parseSkill(
          "deploy",
          `${frontmatter.replace("name: probe", "name: deploy")}${body}\n` +
            "Deploying needs explicit approval.\n",
        ),
      );
    const commands = "```bash\npnpm wrangler deploy --dry-run\npnpm wrangler rollback <id>\n```";
    const gate =
      "1. **Approval gate.** Before each command that changes Cloudflare state, ask the operator.\n";
    expect(deployProbe(`${gate}${commands}`)).toEqual([]);
    expect(deployProbe(commands)).toContain("deploy: approval gate missing");
    // Other Cloudflare products stay off limits, and other skills stay local-only.
    expect(deployProbe(`${gate}\`wrangler kv namespace create X\``)).not.toEqual([]);
    // `--remote` only for the deploy skill's D1 commands, never for `wrangler dev`.
    expect(
      deployProbe(`${gate}\`pnpm wrangler d1 migrations apply PASSPORT_DB --remote\``),
    ).toEqual([]);
    expect(deployProbe(`${gate}\`pnpm wrangler dev --remote\``)).not.toEqual([]);
    expect(probe("`pnpm wrangler d1 migrations apply PASSPORT_DB --remote`")).not.toEqual([]);
    expect(probe(commands)).not.toEqual([]);
    // Only the deploy and security-review skills may name a local secrets file they do not create.
    expect(probe("Never print `.dev.vars`.")).toContain(".dev.vars: does not exist");
  });

  it("flags a skill without the approval rule", () => {
    const problems = skillProblems(parseSkill("probe", `${frontmatter}Nothing else.\n`));
    expect(problems).toContain("must say deploys need the operator's explicit approval");
  });
});
