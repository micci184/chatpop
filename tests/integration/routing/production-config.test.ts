import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { experimental_readRawConfig } from "wrangler";

// wrangler.jsonc is what gets deployed (`.dev.vars` never is). Secrets must stay secrets in the
// top-level configuration and in every named environment (I-32).
const root = fileURLToPath(new URL("../../../", import.meta.url));
const { rawConfig } = experimental_readRawConfig({ config: `${root}wrangler.jsonc` });

type EnvConfig = { vars?: Record<string, unknown>; secrets?: { required?: string[] } };
const environments: [string, EnvConfig][] = [
  ["top level", rawConfig as EnvConfig],
  ...Object.entries((rawConfig.env ?? {}) as Record<string, EnvConfig>),
];

describe("production configuration", () => {
  it.each(environments)("requires SESSION_SECRET as a secret, not a var (%s)", (_name, config) => {
    expect(config.secrets?.required).toContain("SESSION_SECRET");
    expect(Object.keys(config.vars ?? {})).not.toContain("SESSION_SECRET");
  });
});
