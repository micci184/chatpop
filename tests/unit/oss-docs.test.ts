import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// OSS documentation and repository policies (I-29): the license, the links and commands the docs name, the
// license table, and the statements the docs must make. Keeps the docs in step with the repository.

const ROOT = join(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const pkg = JSON.parse(read("package.json")) as {
  license?: string;
  engines: { node: string };
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
};

const DOCS = [
  "README.md",
  "README.ja.md",
  "SECURITY.md",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "docs/licenses.md",
  ".github/pull_request_template.md",
];
const TEMPLATES = [
  ".github/ISSUE_TEMPLATE/config.yml",
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/feature_request.yml",
  ".github/ISSUE_TEMPLATE/contact_request.yml",
];

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens. */
function slug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function anchors(path: string): Set<string> {
  return new Set([...read(path).matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => slug(m[1] ?? "")));
}

/** Relative link targets in Markdown (`[x](target)`) and HTML (`href` / `src`), external URLs excluded. */
function links(source: string): string[] {
  const targets = [
    ...[...source.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1] ?? ""),
  ];
  return targets.filter((t) => !/^[a-z]+:/i.test(t));
}

describe("license (I-29)", () => {
  it("is the MIT License for chatpop contributors, also in package.json", () => {
    const license = read("LICENSE");
    expect(license.startsWith("MIT License\n")).toBe(true);
    expect(license).toMatch(/^Copyright \(c\) \d{4} chatpop contributors$/m);
    expect(license).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND');
    expect(pkg.license).toBe("MIT");
  });

  it("lists every bundled package with its installed version and license", () => {
    const rows = [
      ...read("docs/licenses.md").matchAll(
        /^\| ([@\w/.-]+) \| ([\d.]+) \| ([\w.-]+) \| ([^|]*)\|/gm,
      ),
    ]
      .map((m) => ({
        name: m[1] as string,
        version: m[2],
        license: m[3],
        via: (m[4] ?? "").trim(),
      }))
      .filter((row) => row.name !== "Package");
    expect(rows.map((row) => row.name)).toEqual(
      expect.arrayContaining(Object.keys(pkg.dependencies)),
    );
    for (const row of rows) {
      if (!row.via) expect(pkg.dependencies[row.name], row.name).toBe(row.version);
      // pnpm layout: a transitive package sits next to the package that depends on it.
      const base = row.via
        ? join(
            realpathSync(join(ROOT, "node_modules", row.via)),
            ...row.via.split("/").map(() => ".."),
          )
        : join(ROOT, "node_modules");
      const installed = JSON.parse(readFileSync(join(base, row.name, "package.json"), "utf8")) as {
        version: string;
        license: string;
      };
      expect({ name: row.name, version: installed.version, license: installed.license }).toEqual({
        name: row.name,
        version: row.version,
        license: row.license,
      });
    }
  });
});

describe("repository policy files (I-29)", () => {
  it("exist", () => {
    for (const path of [...DOCS, ...TEMPLATES, "LICENSE"]) {
      expect(existsSync(join(ROOT, path)), path).toBe(true);
    }
  });

  it("link only to files and headings that exist", () => {
    const broken: string[] = [];
    for (const doc of DOCS) {
      for (const target of links(read(doc))) {
        const [file = "", anchor] = target.split("#");
        const path = file ? relative(ROOT, join(ROOT, dirname(doc), file)) : doc;
        if (!existsSync(join(ROOT, path))) broken.push(`${doc}: ${target}`);
        else if (anchor && path.endsWith(".md") && !anchors(path).has(anchor)) {
          broken.push(`${doc}: ${target} (no such heading)`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("name only real pnpm scripts and the pinned Node.js version", () => {
    const builtins = new Set(["install", "exec", "dev", "build", "test", "--version"]);
    for (const doc of [...DOCS, ...TEMPLATES]) {
      for (const [, command] of read(doc).matchAll(/(?:^|`)\s*pnpm ([a-z][\w:-]*)/gm)) {
        if (builtins.has(command as string) && !((command as string) in pkg.scripts)) continue;
        expect(pkg.scripts, `${doc}: pnpm ${command}`).toHaveProperty([command as string]);
      }
    }
    const minimum = pkg.engines.node.replace(/^>=\s*/, "").replace(/\.0$/, "");
    expect(read("README.md")).toContain(`Node.js >= ${minimum}`);
    expect(read("README.ja.md")).toContain(`Node.js ${minimum} 以上`);
  });

  it("send vulnerabilities to private reporting only, like the security-review skill", () => {
    const security = read("SECURITY.md");
    expect(security).toContain("Report a vulnerability");
    expect(security).toMatch(/never put vulnerability details in a public issue/i);
    expect(read(".claude/skills/security-review/SKILL.md")).toContain("SECURITY.md");
    const config = read(".github/ISSUE_TEMPLATE/config.yml");
    expect(config).toContain("blank_issues_enabled: false");
    expect(config).toContain("/security/advisories/new");
    for (const template of TEMPLATES.filter((t) => !t.endsWith("config.yml"))) {
      expect(read(template), template).toMatch(/SECURITY\.md|private/i);
    }
  });
});

describe("what the READMEs must say (I-29)", () => {
  it("disclaims absolute anonymity and E2EE, and that OSS does not exempt operators", () => {
    const en = read("README.md");
    expect(en).toContain("No absolute anonymity and no end-to-end encryption.");
    expect(en).toContain("Open source does not exempt anyone from operator duties.");
    expect(en).toContain("docs/legal-review.md");
    const ja = read("README.ja.md");
    expect(ja).toContain("絶対的な匿名性やエンドツーエンド暗号化（E2EE）は保証しません。");
    expect(ja).toContain("OSS であることは運営上の義務を免除しません。");
    expect(ja).toContain("docs/legal-review.md");
  });

  it("do not claim a public or deployed service", () => {
    for (const doc of ["README.md", "README.ja.md"]) {
      const text = read(doc);
      expect(text, doc).not.toMatch(/workers\.dev|https:\/\/chatpop\./);
    }
    expect(read("README.md")).toContain("There is no public chatpop service yet");
    expect(read("README.ja.md")).toContain("chatpop の公開サービスはまだ存在せず");
  });
});
