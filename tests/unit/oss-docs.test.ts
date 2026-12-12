import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  bundledData,
  productionPackages,
  renderThirdPartyNotices,
} from "../../scripts/third-party-licenses.ts";
import { BRANDING } from "../../src/config/branding";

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

/** The MIT License as published (opensource.org/license/mit), with the year and holder filled in. */
const MIT_TEXT = `MIT License

Copyright (c) <year> chatpop contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

describe("license (I-29)", () => {
  it("is the standard MIT License for chatpop contributors, also in package.json", () => {
    const license = read("LICENSE").replace(/^Copyright \(c\) \d{4} /m, "Copyright (c) <year> ");
    expect(license).toBe(MIT_TEXT);
    expect(pkg.license).toBe("MIT");
  });

  it("lists exactly the production dependency closure, with installed versions and licenses", () => {
    const rows = [
      ...read("docs/licenses.md").matchAll(/^\| ([@\w/.-]+) \| ([\d.]+) \| ([\w.-]+) \|/gm),
    ]
      .map((m) => ({ name: m[1] as string, version: m[2] as string, license: m[3] as string }))
      .filter((row) => row.name !== "Package")
      .sort((a, b) => a.name.localeCompare(b.name));
    const installed = productionPackages(ROOT).map(({ name, version, license }) => ({
      name,
      version,
      license,
    }));
    expect(installed.map((p) => p.name)).toEqual(
      expect.arrayContaining(Object.keys(pkg.dependencies)),
    );
    expect(rows).toEqual(installed);
  });

  it("ships the full license text of every production dependency with the build", () => {
    const packages = productionPackages(ROOT);
    const notices = renderThirdPartyNotices(packages);
    for (const p of packages) {
      expect(p.licenseText, p.name).not.toBe("");
      expect(notices).toContain(`${p.name} ${p.version} (${p.license})`);
      expect(notices).toContain(p.licenseText);
    }
    expect(read("vite.config.ts")).toContain("THIRD_PARTY_LICENSES.txt");
  });

  it("ships the notices of the bundled CLDR and Wikidata data, and lists them", () => {
    const data = bundledData(ROOT);
    const notices = renderThirdPartyNotices(productionPackages(ROOT), data);
    const doc = read("docs/licenses.md");
    for (const item of data) {
      expect(item.licenseText, item.name).not.toBe("");
      expect(notices).toContain(item.licenseText);
      expect(doc).toContain(`| ${item.name} | ${item.license} |`);
    }
    expect(notices).toContain("Copyright © 2001–2026 Unicode, Inc.");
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

  it("send vulnerabilities to private reporting only, as the security-review skill does", () => {
    const flat = (text: string) => text.replace(/\s+/g, " ");
    const security = flat(read("SECURITY.md"));
    const skill = flat(read(".claude/skills/security-review/SKILL.md"));
    // One channel, named the same way in both.
    for (const text of [security, skill]) {
      expect(text).toContain("Private Vulnerability Reporting");
      expect(text).toContain("Report a vulnerability");
    }
    expect(skill).toContain("`SECURITY.md`");
    // Neither sends anyone to a public channel, not even without details, while private reporting is off.
    expect(security).toContain("There is no other channel.");
    expect(security).toContain(
      "Do not open an issue, pull request or discussion about it, not even one without details",
    );
    expect(skill).toContain("Do not open a public issue for it, even a vague one");
    // Apart from prohibitions ("Do not open …"), no sentence asks anyone to open an issue.
    const instructions = security
      .split(/(?<=\.) /)
      .filter((sentence) => !/^(Do not|Never)\b/.test(sentence));
    expect(
      instructions.filter((sentence) => /\bopen an? [^.]*\b(issue|discussion)/i.test(sentence)),
    ).toEqual([]);
    expect(security).not.toMatch(/contact request/i);
    expect(existsSync(join(ROOT, ".github/ISSUE_TEMPLATE/contact_request.yml"))).toBe(false);
    // Both say what to do if it is ever unavailable: wait, no public channel.
    expect(security).toContain(
      "If the button is ever missing, private reporting is temporarily unavailable",
    );
    expect(skill).toContain("If it is ever unavailable (the button is missing)");
    expect(flat(read("docs/legal-review.md"))).toContain(
      "GitHub Private Vulnerability Reporting stays enabled on the repository",
    );
    // Every link to the reporting form or the policy names this repository (forks replace them).
    const form = `${BRANDING.repositoryUrl}/security/advisories/new`;
    expect(read("SECURITY.md")).toContain(`(${form})`);
    const config = read(".github/ISSUE_TEMPLATE/config.yml");
    expect(config).toContain("blank_issues_enabled: false");
    expect(config).toContain(`url: ${form}`);
    expect(config).toContain(`url: ${BRANDING.repositoryUrl}/blob/main/SECURITY.md`);
    const repoLinks = [
      ...`${read("SECURITY.md")}${config}`.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+/g),
    ];
    for (const [link] of repoLinks) expect(link).toBe(BRANDING.repositoryUrl);
    for (const template of TEMPLATES.filter((t) => !t.endsWith("config.yml"))) {
      expect(read(template), template).toContain("SECURITY.md");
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
    // Only links to these hosts: no deployment URL, workers.dev address or other environment in the docs.
    const allowedHosts = new Set(["github.com", "localhost"]);
    for (const doc of [...DOCS, ...TEMPLATES, "LICENSE"]) {
      const text = read(doc);
      expect(text, doc).not.toMatch(/workers\.dev/);
      const hosts = [...text.matchAll(/\bhttps?:\/\/([\w.-]+)/g)].map((m) => m[1] as string);
      expect(
        hosts.filter((host) => !allowedHosts.has(host)),
        doc,
      ).toEqual([]);
    }
    expect(read("README.md")).toContain("There is no public chatpop service yet");
    expect(read("README.ja.md")).toContain("chatpop の公開サービスはまだ存在せず");
  });
});
