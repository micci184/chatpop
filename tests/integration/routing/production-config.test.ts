import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { experimental_readRawConfig } from "wrangler";

// wrangler.jsonc is what gets deployed (`.dev.vars` never is). Development-only switches must not be
// reachable from it, in the top-level configuration or in any named environment (I-32).
const root = fileURLToPath(new URL("../../../", import.meta.url));
const { rawConfig } = experimental_readRawConfig({ config: `${root}wrangler.jsonc` });

const DEV_ONLY_VARIABLES = ["DEV_TURNSTILE_STUB"];

type EnvConfig = { vars?: Record<string, unknown>; secrets?: { required?: string[] } };
const environments: [string, EnvConfig][] = [
  ["top level", rawConfig as EnvConfig],
  ...Object.entries((rawConfig.env ?? {}) as Record<string, EnvConfig>),
];

describe("production configuration", () => {
  it.each(environments)("does not enable development-only variables (%s)", (_name, config) => {
    for (const name of DEV_ONLY_VARIABLES) {
      expect(Object.keys(config.vars ?? {})).not.toContain(name);
      expect(config.secrets?.required ?? []).not.toContain(name);
    }
  });

  it.each(environments)("requires SESSION_SECRET as a secret, not a var (%s)", (_name, config) => {
    expect(config.secrets?.required).toContain("SESSION_SECRET");
    expect(Object.keys(config.vars ?? {})).not.toContain("SESSION_SECRET");
  });
});
