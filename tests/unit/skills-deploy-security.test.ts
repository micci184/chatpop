import { describe, expect, it } from "vitest";
import deploySkill from "../../.claude/skills/deploy/SKILL.md?raw";
import securityReviewSkill from "../../.claude/skills/security-review/SKILL.md?raw";
import { REQUIRED_SECRETS } from "../../scripts/deploy-config-rules";

// Review checks for the deployment and security-review Agent Skills (I-27): the safety rules an agent
// relies on must stay in the text, and the text itself must not carry anything environment-specific.

const skills = [
  { dir: "deploy", text: deploySkill },
  { dir: "security-review", text: securityReviewSkill },
];

function frontmatter(text: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match?.[1]) return {};
  return Object.fromEntries(
    match[1].split("\n").map((line) => {
      const colon = line.indexOf(":");
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }),
  );
}

describe.each(skills)("$dir skill", ({ dir, text }) => {
  it("has frontmatter whose name matches its directory and a description", () => {
    const meta = frontmatter(text);
    expect(meta.name).toBe(dir);
    expect(meta.description?.length).toBeGreaterThan(80);
    expect(meta.description?.length).toBeLessThanOrEqual(1024);
  });

  it("contains no account ids, real Turnstile keys or secret-looking values", () => {
    // 32-hex-digit Cloudflare account / zone ids.
    expect(text).not.toMatch(/\b[0-9a-f]{32}\b/i);
    // Real Turnstile keys start with 0x4; test keys (1x/2x/3x) are public and fine.
    expect(text).not.toMatch(/\b0x4[A-Za-z0-9_-]{10,}/);
    expect(text).not.toMatch(/(SECRET|TOKEN|PASSWORD)[A-Z_]*\s*=\s*[A-Za-z0-9+/]{12,}/);
    expect(text).not.toMatch(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i);
  });

  it("points to private vulnerability reporting instead of public issues", () => {
    expect(text).toMatch(/private reporting, never a public issue|Private Vulnerability Reporting/);
  });
});

describe("deploy skill", () => {
  it("requires explicit operator approval before changing Cloudflare", () => {
    expect(deploySkill).toContain("**Approval gate.**");
    expect(deploySkill).toMatch(/clear "yes" in chat for \*that\* command/);
    for (const command of [
      "wrangler deploy",
      "wrangler secret put",
      "wrangler rollback",
      "wrangler delete",
    ]) {
      expect(deploySkill).toContain(command);
    }
  });

  it("asks about exposure, cost and account before each approval", () => {
    expect(deploySkill).toContain("**Exposure:**");
    expect(deploySkill).toContain("**Cost:**");
    expect(deploySkill).toContain("**Account:**");
    expect(deploySkill).toContain("**Never change plans or billing.**");
  });

  it("never handles or prints secret values", () => {
    expect(deploySkill).toContain("**Never handle secret values.**");
    for (const name of REQUIRED_SECRETS) expect(deploySkill).toContain(name);
    // Secrets are entered at Wrangler's prompt or piped, never given as an argument.
    expect(deploySkill).not.toMatch(/secret put \S+ +\S+/);
    expect(deploySkill).toContain(
      "openssl rand -base64 32 | pnpm wrangler secret put SESSION_SECRET",
    );
  });

  it("keeps an explicit private-reporting statement", () => {
    expect(deploySkill).toContain("private reporting, never a public issue");
  });

  it("checks the emergency stop a rollback restores", () => {
    expect(deploySkill).toContain(
      "**A rollback also restores that version's vars, including `EMERGENCY_STOP`.**",
    );
    expect(deploySkill).toContain("pnpm wrangler versions view <version-id>");
    expect(deploySkill).toContain("it needs the rule-6\n    publication approval");
  });

  it("deploys with the emergency stop on until publication is approved", () => {
    expect(deploySkill).toContain("pnpm wrangler deploy --var EMERGENCY_STOP:on");
    expect(deploySkill).toContain("**Never open the service without the publication gate.**");
  });

  it("documents every finding pnpm check:deploy can report", () => {
    for (const id of [
      "secret-in-vars",
      "secret-not-required",
      "emergency-stop-invalid",
      "account-id-committed",
      "example-has-value",
      "secret-file-tracked",
      "wrangler-unreadable",
      "routes-committed",
      "workers-dev-public",
      "example-missing",
    ]) {
      expect(deploySkill).toContain(`\`${id}\``);
    }
  });

  it("covers authentication, smoke test, stop, rollback and removal", () => {
    for (const heading of [
      "## 2. Authenticate",
      "## 4. Secrets",
      "## 6. Smoke test",
      "## 7. Stop, roll back, remove",
    ]) {
      expect(deploySkill).toContain(heading);
    }
  });
});

describe("security-review skill", () => {
  it("keeps vulnerability details out of public issues, PRs and commits", () => {
    expect(securityReviewSkill).toContain("**Nothing exploitable goes public.**");
    expect(securityReviewSkill).toContain("**Report privately.**");
    expect(securityReviewSkill).toContain("Private Vulnerability Reporting");
  });

  it("checks configuration, authorization, logging, limits and the publication gate", () => {
    for (const heading of [
      "### Configuration and secrets",
      "### Authorization and trust boundaries",
      "### Logging and storage (privacy)",
      "### Limits and resource protection",
      "### Headers and rendering",
      "### Before deploying or publishing",
    ]) {
      expect(securityReviewSkill).toContain(heading);
    }
    expect(securityReviewSkill).toContain("pnpm check:deploy");
  });
});
