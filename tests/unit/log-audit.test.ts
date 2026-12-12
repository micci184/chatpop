import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Static log audit (I-24): every log statement in the code bundled into the Worker has the one allowed
// shape, `console.<level>(JSON.stringify({ event: "<literal>", category: <fixed label> }))`, so no log
// line can carry a message body, token, cookie, IP or identifier. The runtime side (what is actually
// logged over a full session lifecycle) is tests/integration/workerd/validation.test.ts.

const ROOT = join(import.meta.dirname, "../..");
/** Everything the Worker bundle is built from (src/client is the SPA, which never reaches the Worker). */
const WORKER_SOURCES = ["src/server", "src/shared", "src/config"];
/** Generated Worker types: documentation comments only, no code that runs. */
const IGNORED = new Set(["src/server/worker-configuration.d.ts"]);

/**
 * A `category` that is a variable rather than a literal, where every value it can hold is a fixed label.
 * The count per file is exact, so a new variable category anywhere fails until it is reviewed and listed.
 */
const VARIABLE_CATEGORIES: Record<string, { count: number; why: string }> = {
  "src/server/durable-objects/matching-coordinator.ts": {
    count: 2,
    why: "assigned only from string literals (attachment_write_failed, attachment_unreadable, ended_socket_still_matched)",
  },
  "src/server/security/turnstile.ts": {
    count: 1,
    why: "logOperatorEvent(category): called only with outcome.kind or a code filtered by OPERATOR_ERROR_CODES",
  },
};

/** Fixed-label category expressions allowed anywhere. */
const CATEGORY_EXPRESSIONS = '("[a-z_]+"|errorCategory\\([A-Za-z]+\\)|outcome\\.kind)';

/** Allowed (whitespace removed). `category` alone is the shorthand for a listed variable category. */
const ALLOWED = new RegExp(
  "^console\\.(error|warn|info|log)\\(JSON\\.stringify\\(\\{" +
    'event:"[a-z_]+",' +
    `category(:${CATEGORY_EXPRESSIONS})?,?` +
    "\\}\\),?\\)$",
);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !IGNORED.has(relative(ROOT, path)) ? [path] : [];
  });
}

const FILES = WORKER_SOURCES.flatMap((dir) => sourceFiles(join(ROOT, dir))).map((path) => ({
  file: relative(ROOT, path),
  source: readFileSync(path, "utf8"),
}));

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

/** The full text of the call starting at `start` (the `console` token), up to its closing paren. */
function callText(source: string, start: number): string {
  const open = source.indexOf("(", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "(") depth++;
    else if (source[i] === ")" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error("unbalanced console call");
}

/** Every `console.<level>(…)` call, whitespace removed, with its location. */
function consoleCalls(): { file: string; at: string; call: string }[] {
  return FILES.flatMap(({ file, source }) =>
    [...source.matchAll(/\bconsole\s*\.\s*\w+\s*\(/g)].map((match) => ({
      file,
      at: `${file}:${lineOf(source, match.index)}`,
      call: callText(source, match.index).replace(/\s+/g, ""),
    })),
  );
}

describe("log statements in the Worker bundle (I-24)", () => {
  it("finds the log statements", () => {
    // Guards the scan itself: a broken pattern would make the next tests pass vacuously.
    expect(consoleCalls().length).toBeGreaterThan(5);
  });

  it("logs only { event, category } with a fixed label: never a body, token, cookie, IP or identifier", () => {
    const offending = consoleCalls().filter(({ call }) => !ALLOWED.test(call));
    expect(offending).toEqual([]);
  });

  it("uses a variable category only where it is reviewed and listed", () => {
    const counts: Record<string, number> = {};
    for (const { file, call } of consoleCalls()) {
      if (/category\}\)/.test(call) || /category,\}\)/.test(call)) {
        counts[file] = (counts[file] ?? 0) + 1;
      }
    }
    const listed = Object.fromEntries(
      Object.entries(VARIABLE_CATEGORIES).map(([file, { count }]) => [file, count]),
    );
    expect(counts).toEqual(listed);
  });

  it("passes only fixed labels to the Turnstile operator log", () => {
    const turnstile = FILES.find(({ file }) => file === "src/server/security/turnstile.ts");
    const args = [...(turnstile?.source ?? "").matchAll(/\blogOperatorEvent\(([^)]*)\)/g)]
      .map((match) => match[1]?.trim())
      .filter((arg) => arg !== "category: string");
    expect(args.length).toBeGreaterThan(0);
    for (const arg of args) expect(["outcome.kind", "code"]).toContain(arg);
    // `code` is logged only after the OPERATOR_ERROR_CODES filter, never a raw Siteverify value.
    expect(turnstile?.source).toMatch(
      /if \(OPERATOR_ERROR_CODES\.has\(code\)\) logOperatorEvent\(code\)/,
    );
  });

  it("never reaches console other than by a direct console.<level>(…) call", () => {
    // Every mention of `console` in code (comments removed) must start such a call: no `console["log"]`,
    // no `const { error } = console`, no `globalThis.console`, no passing or aliasing it.
    const indirect = FILES.flatMap(({ file, source }) => {
      const code = source
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
        .replace(/\/\/.*$/gm, "");
      return [...code.matchAll(/\bconsole\b/g)]
        .filter((match) => {
          const before = code.slice(0, match.index).trimEnd();
          const after = code.slice(match.index + "console".length);
          return /[\w$.]$/.test(before) || !/^\s*\.\s*(error|warn|info|log)\s*\(/.test(after);
        })
        .map((match) => `${file}:${lineOf(code, match.index)}`);
    });
    expect(indirect).toEqual([]);
  });
});
