// The Agent Skills (I-26) must match the repository: every `pnpm` script and file they name exists, the
// local secrets they set up are the ones the Worker requires, and they never tell an agent to deploy or
// touch a Cloudflare account.
import { describe, expect, it } from "vitest";
import customize from "../../../.claude/skills/customize/SKILL.md?raw";
import setup from "../../../.claude/skills/setup/SKILL.md?raw";
import devVarsExample from "../../../.dev.vars.example?raw";
import packageJson from "../../../package.json";
import wranglerConfig from "../../../wrangler.jsonc?raw";

const SKILLS = { setup, customize } as const;

// Lazy glob: only the file names are collected, nothing is loaded.
const REPO_FILES = new Set(
  Object.keys(
    import.meta.glob(
      [
        "/**/*",
        "/.dev.vars.example",
        "/.nvmrc",
        "!/node_modules/**",
        "!/dist/**",
        "!/.wrangler/**",
        "!/.git/**",
      ],
      { query: "?url" },
    ),
  ).map((path) => path.slice(1)),
);

// Built-in pnpm commands the skills may use besides package.json scripts.
const PNPM_BUILTINS = new Set(["install", "--version"]);

function frontmatter(skill: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(skill);
  if (!match?.[1]) return {};
  return Object.fromEntries(
    match[1].split("\n").map((line) => {
      const index = line.indexOf(":");
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
  );
}

// Code only: fenced blocks and inline code, not prose such as "pnpm comes from …".
function code(skill: string): string {
  const fenced = [...skill.matchAll(/^```\w*\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
  const inline = [...skill.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? "");
  return [...fenced, ...inline].join("\n");
}

function pnpmCommands(skill: string): string[] {
  return [...code(skill).matchAll(/^\s*pnpm ([\w:-]+)/gm)].map((match) => match[1] ?? "");
}

// Repository paths written in backticks, e.g. `src/config/branding.ts` or `public/assets/theme.css`.
function repoPaths(skill: string): string[] {
  return [
    ...skill.matchAll(
      /`((?:src|public|examples|docs|tests)\/[\w./-]+|[\w.-]+\.(?:jsonc?|md|example))`/g,
    ),
  ]
    .map((match) => match[1] ?? "")
    .filter((path) => !path.includes("<") && !path.includes("*"));
}

describe("Agent Skills", () => {
  it.each(Object.entries(SKILLS))(
    "%s has a name matching its folder and a description",
    (name, skill) => {
      const meta = frontmatter(skill);
      expect(meta.name).toBe(name);
      expect(meta.description?.length).toBeGreaterThan(40);
    },
  );

  it.each(Object.entries(SKILLS))("%s runs only pnpm scripts that exist", (_name, skill) => {
    const scripts = Object.keys(packageJson.scripts);
    const commands = pnpmCommands(skill);
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      expect(scripts.includes(command) || PNPM_BUILTINS.has(command), `pnpm ${command}`).toBe(true);
    }
  });

  it.each(Object.entries(SKILLS))("%s names only files that exist", (_name, skill) => {
    const paths = repoPaths(skill);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      // A path without an extension is a folder.
      const exists = !/\.\w+$/.test(path)
        ? [...REPO_FILES].some((file) => file.startsWith(path.endsWith("/") ? path : `${path}/`))
        : REPO_FILES.has(path);
      expect(exists, path).toBe(true);
    }
  });

  it("setup prepares exactly the secrets the Worker requires", () => {
    const required = /"required":\s*\[([^\]]*)\]/.exec(wranglerConfig)?.[1];
    const keys = [...(required ?? "").matchAll(/"(\w+)"/g)].map((match) => match[1] ?? "");
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(setup).toContain(key);
      expect(devVarsExample).toMatch(new RegExp(`^${key}=`, "m"));
    }
  });

  it("setup never prints .dev.vars", () => {
    expect(setup).not.toMatch(/\b(cat|less|more|head|tail)\s+\.dev\.vars\b/);
    expect(setup).not.toMatch(/echo\s+"?\$s\b/);
  });

  it.each(Object.entries(SKILLS))(
    "%s mentions Cloudflare account commands only to forbid them",
    (_name, skill) => {
      const lines = skill.split("\n").filter((line) => /wrangler (deploy|login|secret)/.test(line));
      for (const line of lines) {
        expect(line).toMatch(/^- Do not\b/);
      }
      expect(skill).toMatch(/explicit approval/);
    },
  );

  it.each(Object.entries(SKILLS))("%s contains no real secrets", (_name, skill) => {
    // Turnstile secret keys look like 0x…; the skills must not carry any, test keys included.
    expect(skill).not.toMatch(/\b0x[0-9A-Za-z_-]{20,}\b/);
    expect(skill).not.toMatch(/\b[0-9]x0{20,}[0-9A-Z]{2}\b/);
    expect(skill).not.toMatch(/SESSION_SECRET=[A-Za-z0-9+/]{8,}/);
  });
});
