import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestHarness } from "wrangler";
import {
  TURNSTILE_TEST_SECRET_KEYS,
  TURNSTILE_TEST_SITE_KEYS,
} from "../../../src/shared/turnstile";

// The production build (vite.config.ts + wrangler.jsonc + the Cloudflare Vite plugin, as `pnpm build`
// runs it) must never accept Turnstile test keys: the loopback exception is compiled out, and a test
// secret is refused before any call to Siteverify, so this test never reaches the network.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const SECRETS: Record<string, string> = {
  SESSION_SECRET: "vitest-only-session-secret-not-a-real-key",
  TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEYS.pass,
};
let outDir = "";

/** Runs `fn` with the secrets provided the way CI/local shells can (process env, no .dev.vars). */
async function withSecrets<T>(fn: () => Promise<T>): Promise<T> {
  const previous = Object.fromEntries(Object.keys(SECRETS).map((k) => [k, process.env[k]]));
  Object.assign(process.env, SECRETS);
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), "chatpop-build-"));
  // `pnpm build` runs with NODE_ENV unset (Vite then uses "production"); Vitest sets it to "test",
  // which would make Vite treat the build as a development build. No VITE_TURNSTILE_SITE_KEY, like CI.
  const previousNodeEnv = process.env.NODE_ENV;
  const previousSiteKey = process.env.VITE_TURNSTILE_SITE_KEY;
  process.env.NODE_ENV = "production";
  delete process.env.VITE_TURNSTILE_SITE_KEY;
  const builder = await createBuilder({
    root,
    logLevel: "silent",
    environments: {
      client: { build: { outDir: join(outDir, "client") } },
      chatpop: { build: { outDir: join(outDir, "chatpop") } },
    },
  });
  try {
    await builder.buildApp();
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    if (previousSiteKey !== undefined) process.env.VITE_TURNSTILE_SITE_KEY = previousSiteKey;
  }
}, 120_000);

afterAll(async () => {
  if (outDir) await rm(outDir, { recursive: true, force: true });
});

describe("Turnstile in the production build", () => {
  it("compiles the local test-key exception out of the Worker", async () => {
    const bundle = await readFile(join(outDir, "chatpop", "index.js"), "utf8");
    expect(bundle).toContain("challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(bundle).not.toMatch(/isLoopbackHost|isTestSecretAllowed/);
  });

  it("does not ship a test sitekey in the SPA", async () => {
    const assets = join(outDir, "client", "assets");
    const files = (await readdir(assets)).filter((f) => f.endsWith(".js"));
    const code = (await Promise.all(files.map((f) => readFile(join(assets, f), "utf8")))).join(
      "\n",
    );
    expect(code).toContain("challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
    for (const key of Object.values(TURNSTILE_TEST_SITE_KEYS)) expect(code).not.toContain(key);
  });

  it("refuses a test secret key even on localhost (500, no Siteverify call)", async () => {
    const built = JSON.parse(await readFile(join(outDir, "chatpop", "wrangler.json"), "utf8"));
    await withSecrets(async () => {
      const server = createTestHarness({
        root: join(outDir, "chatpop"),
        workers: [{ config: { ...built, assets: undefined } }],
      });
      await server.listen();
      try {
        // Absolute URL: the Worker sees a loopback host, the one place test keys are allowed in dev.
        const res = await server.fetch("http://localhost/api/session", {
          method: "POST",
          headers: { Origin: "http://localhost", "Content-Type": "application/json" },
          body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" }),
        });
        expect(res.status).toBe(500);
        expect(res.headers.get("Set-Cookie")).toBeNull();
        expect(await res.json()).toEqual({ error: "internal_error" });
      } finally {
        await server.close();
      }
    });
  });
});
