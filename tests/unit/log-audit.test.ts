import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Static log audit (I-24): every log statement in the server code has the one allowed shape,
// `console.<level>(JSON.stringify({ event: "<literal>", category: <expression> }))`, so no log line
// can carry a message body, token, cookie, IP or identifier. The runtime side (what is actually logged
// over a full session lifecycle) is tests/integration/workerd/validation.test.ts.

const ROOT = join(import.meta.dirname, "../..");
const SERVER = join(ROOT, "src/server");
/** Generated Worker types: documentation comments only, no code that runs. */
const IGNORED = new Set(["src/server/worker-configuration.d.ts"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !IGNORED.has(relative(ROOT, path)) ? [path] : [];
  });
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

/**
 * Allowed (whitespace removed): one `JSON.stringify` of an object literal with exactly `event` (a string
 * literal) and `category` (a string literal, a local variable, `errorCategory(err)` or `outcome.kind`;
 * each of those yields a fixed label: see src/server/error-category.ts and the call sites).
 */
const ALLOWED = new RegExp(
  "^console\\.(error|warn|info|log)\\(JSON\\.stringify\\(\\{" +
    'event:"[a-z_]+",' +
    'category(:("[a-z_]+"|[A-Za-z]+|errorCategory\\([A-Za-z]+\\)|outcome\\.kind))?,?' +
    "\\}\\),?\\)$",
);

/** Every `console.<level>(…)` call in the server sources, whitespace removed, with its location. */
function consoleCalls(): { at: string; call: string }[] {
  return sourceFiles(SERVER).flatMap((path) => {
    const source = readFileSync(path, "utf8");
    return [...source.matchAll(/\bconsole\s*\.\s*\w+\s*\(/g)].map((match) => {
      const line = source.slice(0, match.index).split("\n").length;
      return {
        at: `${relative(ROOT, path)}:${line}`,
        call: callText(source, match.index).replace(/\s+/g, ""),
      };
    });
  });
}

describe("server log statements (I-24)", () => {
  it("finds the server's log statements", () => {
    // Guards the scan itself: a broken pattern would make the next test pass vacuously.
    expect(consoleCalls().length).toBeGreaterThan(5);
  });

  it("logs only { event, category }: never a body, token, cookie, IP or identifier", () => {
    const offending = consoleCalls().filter(({ call }) => !ALLOWED.test(call));
    expect(offending).toEqual([]);
  });
});
