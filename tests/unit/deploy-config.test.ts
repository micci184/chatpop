import { describe, expect, it } from "vitest";
import devVarsExample from "../../.dev.vars.example?raw";
import {
  checkDeployConfig,
  type DeployConfigInput,
  isSecretBearingPath,
  looksLikeTurnstileTestKey,
  parseJsonc,
} from "../../scripts/deploy-config-rules";
import { isTurnstileTestKey, TURNSTILE_TEST_SECRET_KEYS } from "../../src/shared/turnstile";
import wranglerText from "../../wrangler.jsonc?raw";

const GOOD_WRANGLER = `{
  // comment with "quotes" and a , before }
  "name": "chatpop", /* block */
  "workers_dev": false,
  "secrets": { "required": ["SESSION_SECRET", "TURNSTILE_SECRET_KEY", "PASSPORT_STAMP_SECRET",] },
  "vars": { "EMERGENCY_STOP": "off" },
}`;

function input(overrides: Partial<DeployConfigInput> = {}): DeployConfigInput {
  return {
    wranglerText: GOOD_WRANGLER,
    devVarsExampleText: "# template\nSESSION_SECRET=\n",
    trackedFiles: ["wrangler.jsonc", ".dev.vars.example", "src/server/index.ts"],
    ...overrides,
  };
}

function ids(config: Partial<DeployConfigInput>): string[] {
  return checkDeployConfig(input(config)).map((finding) => finding.id);
}

function withWrangler(patch: Record<string, unknown>): string {
  return JSON.stringify({ ...(parseJsonc(GOOD_WRANGLER) as object), ...patch });
}

describe("checkDeployConfig", () => {
  it("accepts the repository's own configuration (only the workers.dev exposure warning)", () => {
    const findings = checkDeployConfig({
      wranglerText,
      devVarsExampleText: devVarsExample,
      trackedFiles: ["wrangler.jsonc", ".dev.vars.example"],
    });
    expect(findings.filter((finding) => finding.severity === "error")).toEqual([]);
    expect(findings.map((finding) => finding.id)).toEqual(["workers-dev-public"]);
  });

  it("accepts a clean configuration", () => {
    expect(ids({})).toEqual([]);
  });

  it("flags unreadable wrangler.jsonc", () => {
    expect(ids({ wranglerText: "{ not json" })).toContain("wrangler-unreadable");
    expect(ids({ wranglerText: "[]" })).toContain("wrangler-unreadable");
  });

  it("flags a committed account id, at top level and in an environment", () => {
    expect(ids({ wranglerText: withWrangler({ account_id: "0123abcd" }) })).toContain(
      "account-id-committed",
    );
    const env = { env: { staging: { account_id: "x", vars: { EMERGENCY_STOP: "on" } } } };
    expect(ids({ wranglerText: withWrangler(env) })).toContain("account-id-committed");
  });

  it("warns about committed routes", () => {
    const findings = checkDeployConfig(
      input({ wranglerText: withWrangler({ routes: [{ pattern: "chat.example.test" }] }) }),
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ id: "routes-committed", severity: "warning" }),
    );
  });

  it.each(["SESSION_SECRET", "TURNSTILE_SECRET_KEY", "API_TOKEN", "DB_PASSWORD"])(
    "flags %s declared as a plain var",
    (name) => {
      const vars = { EMERGENCY_STOP: "off", [name]: "zq-distinctive-secret-value" };
      const findings = checkDeployConfig(input({ wranglerText: withWrangler({ vars }) }));
      expect(findings.map((finding) => finding.id)).toContain("secret-in-vars");
      // Findings never echo a value.
      expect(JSON.stringify(findings)).not.toContain("zq-distinctive-secret-value");
    },
  );

  it.each([
    ["missing", {}],
    ["misspelt", { EMERGENCY_STOP: "of" }],
    ["not a string", { EMERGENCY_STOP: false }],
  ])("flags an emergency stop that is %s", (_, vars) => {
    expect(ids({ wranglerText: withWrangler({ vars }) })).toContain("emergency-stop-invalid");
  });

  it.each([
    ["misspelt", { EMERGENCY_STOP: "off", PASSPORT_STOP: "of" }],
    ["not a string", { EMERGENCY_STOP: "off", PASSPORT_STOP: true }],
  ])("flags a Passport stop that is %s", (_, vars) => {
    expect(ids({ wranglerText: withWrangler({ vars }) })).toContain("passport-stop-invalid");
  });

  it.each(["on", "off"])("accepts the Passport stop %s, and leaving it unset", (value) => {
    for (const vars of [
      { EMERGENCY_STOP: "off", PASSPORT_STOP: value },
      { EMERGENCY_STOP: "off" },
    ]) {
      expect(ids({ wranglerText: withWrangler({ vars }) })).not.toContain("passport-stop-invalid");
    }
  });

  it.each([
    ["misspelt", { EMERGENCY_STOP: "off", TRANSLATION_STOP: "of" }],
    ["not a string", { EMERGENCY_STOP: "off", TRANSLATION_STOP: true }],
  ])("flags a translation stop that is %s", (_, vars) => {
    expect(ids({ wranglerText: withWrangler({ vars }) })).toContain("translation-stop-invalid");
  });

  it.each(["on", "off"])("accepts the translation stop %s, and leaving it unset", (value) => {
    for (const vars of [
      { EMERGENCY_STOP: "off", TRANSLATION_STOP: value },
      { EMERGENCY_STOP: "off" },
    ]) {
      expect(ids({ wranglerText: withWrangler({ vars }) })).not.toContain(
        "translation-stop-invalid",
      );
    }
  });

  it("flags a committed D1 database id in any scope, and accepts a binding by name", () => {
    const byName = { binding: "PASSPORT_DB", database_name: "chatpop-passport" };
    expect(ids({ wranglerText: withWrangler({ d1_databases: [byName] }) })).not.toContain(
      "d1-database-id-committed",
    );
    for (const extra of [
      { database_id: "00000000-0000-0000-0000-000000000000" },
      { preview_database_id: "x" },
    ]) {
      expect(
        ids({ wranglerText: withWrangler({ d1_databases: [{ ...byName, ...extra }] }) }),
      ).toContain("d1-database-id-committed");
      const inEnv = {
        env: {
          staging: {
            vars: { EMERGENCY_STOP: "on" },
            d1_databases: [{ ...byName, ...extra }],
          },
        },
      };
      expect(ids({ wranglerText: withWrangler(inEnv) })).toContain("d1-database-id-committed");
    }
  });

  it("requires the emergency stop in every environment, because vars are not inherited", () => {
    const env = { env: { production: { name: "chatpop-production" } } };
    const findings = checkDeployConfig(input({ wranglerText: withWrangler(env) }));
    expect(findings).toContainEqual(
      expect.objectContaining({
        id: "emergency-stop-invalid",
        message: expect.stringContaining('env "production"'),
      }),
    );
    const stopped = { env: { production: { vars: { EMERGENCY_STOP: "on" } } } };
    expect(ids({ wranglerText: withWrangler(stopped) })).toEqual([]);
  });

  it("requires both secrets in secrets.required", () => {
    const findings = checkDeployConfig(
      input({ wranglerText: withWrangler({ secrets: { required: ["SESSION_SECRET"] } }) }),
    );
    expect(findings).toContainEqual(
      expect.objectContaining({
        id: "secret-not-required",
        message: expect.stringContaining("TURNSTILE_SECRET_KEY"),
      }),
    );
    expect(ids({ wranglerText: withWrangler({ secrets: undefined }) })).toContain(
      "secret-not-required",
    );
  });

  it("warns unless workers_dev is explicitly false", () => {
    expect(ids({ wranglerText: withWrangler({ workers_dev: true }) })).toEqual([
      "workers-dev-public",
    ]);
  });

  it("flags values in .dev.vars.example other than Turnstile test keys", () => {
    const text = `SESSION_SECRET="zq-distinctive-example-value"\nTURNSTILE_SECRET_KEY=${TURNSTILE_TEST_SECRET_KEYS.pass}\n`;
    const findings = checkDeployConfig(input({ devVarsExampleText: text }));
    expect(findings).toEqual([
      expect.objectContaining({
        id: "example-has-value",
        message: expect.stringContaining("SESSION_SECRET"),
      }),
    ]);
    expect(JSON.stringify(findings)).not.toContain("zq-distinctive-example-value");
    expect(ids({ devVarsExampleText: "TURNSTILE_SECRET_KEY=0x4AAAAAAAzqDistinctive\n" })).toContain(
      "example-has-value",
    );
  });

  it("warns when an environment opts in to workers.dev, but not when it leaves it unset", () => {
    const env = (block: Record<string, unknown>) => ({
      env: { staging: { vars: { EMERGENCY_STOP: "on" }, ...block } },
    });
    const findings = checkDeployConfig(
      input({ wranglerText: withWrangler(env({ workers_dev: true })) }),
    );
    expect(findings).toEqual([
      expect.objectContaining({
        id: "workers-dev-public",
        severity: "warning",
        message: expect.stringContaining('env "staging"'),
      }),
    ]);
    expect(ids({ wranglerText: withWrangler(env({})) })).toEqual([]);
    expect(ids({ wranglerText: withWrangler(env({ workers_dev: false })) })).toEqual([]);
  });

  it("ignores trailing comments after an empty value in .dev.vars.example", () => {
    expect(ids({ devVarsExampleText: "SESSION_SECRET= # fill me\nOTHER=   #note\n" })).toEqual([]);
    // A value followed by a comment still counts, and so does a quoted value containing #.
    expect(ids({ devVarsExampleText: "SESSION_SECRET=zqDistinctiveValue # fill me\n" })).toEqual([
      "example-has-value",
    ]);
    expect(ids({ devVarsExampleText: 'SESSION_SECRET="# zqDistinctive"\n' })).toEqual([
      "example-has-value",
    ]);
  });

  it("checks commented-out assignments in .dev.vars.example", () => {
    const findings = checkDeployConfig(
      input({ devVarsExampleText: "#SESSION_SECRET=zqDistinctiveCommentedValue\n" }),
    );
    expect(findings).toEqual([
      expect.objectContaining({
        id: "example-has-value",
        message: expect.stringContaining("SESSION_SECRET"),
      }),
    ]);
    expect(JSON.stringify(findings)).not.toContain("zqDistinctiveCommentedValue");
    expect(
      ids({
        devVarsExampleText: [
          `# TURNSTILE_SECRET_KEY=${TURNSTILE_TEST_SECRET_KEYS.fail}`,
          "#SESSION_SECRET=",
          "# Generate one with: openssl rand -base64 32 (a = sign in prose is fine)",
          `#   ${TURNSTILE_TEST_SECRET_KEYS.spent}  always fails`,
        ].join("\n"),
      }),
    ).toEqual([]);
  });

  it("warns when .dev.vars.example is missing", () => {
    expect(ids({ devVarsExampleText: null })).toEqual(["example-missing"]);
  });

  it("flags tracked secret-bearing files", () => {
    const findings = checkDeployConfig(
      input({ trackedFiles: [".dev.vars", "apps/.env.production", ".wrangler/state/x.sqlite"] }),
    );
    expect(findings.filter((finding) => finding.id === "secret-file-tracked")).toHaveLength(3);
  });
});

describe("isSecretBearingPath", () => {
  it.each([
    ".dev.vars",
    ".dev.vars.staging",
    ".env",
    ".env.production.local",
    "nested/.env.local",
    "certs/origin.pem",
    "cloudflare.key",
    ".wrangler/deploy/config.json",
    ".cloudflare/x",
  ])("treats %s as secret-bearing", (path) => {
    expect(isSecretBearingPath(path)).toBe(true);
  });

  it.each([
    ".dev.vars.example",
    ".env.example",
    "wrangler.jsonc",
    "docs/keys.md",
    "src/environment.ts",
  ])("allows %s", (path) => {
    expect(isSecretBearingPath(path)).toBe(false);
  });
});

describe("parseJsonc", () => {
  it("keeps comment markers inside strings and drops trailing commas", () => {
    expect(parseJsonc('{ "a": "x // y /* z */", "b": [1, 2,], }')).toEqual({
      a: "x // y /* z */",
      b: [1, 2],
    });
  });

  it("keeps commas inside strings that end a value", () => {
    expect(parseJsonc('{ "a": "x, }" }')).toEqual({ a: "x, }" });
  });

  it("rejects an unterminated block comment", () => {
    expect(() => parseJsonc('{ "a": 1 /* }')).toThrow(SyntaxError);
  });
});

describe("looksLikeTurnstileTestKey", () => {
  it("matches the shared test-key check for published and other values", () => {
    for (const key of [...Object.values(TURNSTILE_TEST_SECRET_KEYS), "0x4AAAAAAA", ""]) {
      expect(looksLikeTurnstileTestKey(key)).toBe(isTurnstileTestKey(key));
    }
  });
});
