import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder, createServer } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { createTestHarness } from "wrangler";

// The development Turnstile stub must work through the real `pnpm dev` path (vite.config.ts +
// wrangler.jsonc + the Cloudflare Vite plugin) and must not exist in the `vite build` output.
// Both run the project's own configuration instead of hand-built bindings.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const SECRET_ENV = "SESSION_SECRET";
const TEST_SECRET = "vitest-only-session-secret-not-a-real-key";
const tempDirs: string[] = [];

afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

/** Runs `fn` with SESSION_SECRET provided the way CI/local shells can (process env, no .dev.vars). */
async function withTestSecret<T>(fn: () => Promise<T>): Promise<T> {
  const previous = process.env[SECRET_ENV];
  process.env[SECRET_ENV] ??= TEST_SECRET;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env[SECRET_ENV];
  }
}

function createSessionRequest(origin: string): {
  method: string;
  headers: Record<string, string>;
  body: string;
} {
  return {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ turnstileToken: "dev-token" }),
  };
}

describe("development Turnstile stub", () => {
  it("lets `vite dev` create sessions on localhost", async () => {
    await withTestSecret(async () => {
      const server = await createServer({
        root,
        logLevel: "silent",
        server: { host: "localhost", port: 0, strictPort: false },
      });
      try {
        await server.listen();
        const base = server.resolvedUrls?.local[0];
        expect(base).toBeDefined();
        const origin = new URL(base ?? "").origin;
        expect(new URL(origin).hostname).toBe("localhost");

        const res = await fetch(`${origin}/api/session`, createSessionRequest(origin));
        expect(res.status).toBe(201);
        expect(res.headers.get("Set-Cookie")).toMatch(/^__Host-chatpop_session=v1\./);
      } finally {
        await server.close();
      }
    });
  });

  it("is compiled out of the production build", async () => {
    const outDir = await mkdtemp(join(tmpdir(), "chatpop-build-"));
    tempDirs.push(outDir);
    // `pnpm build` runs with NODE_ENV unset (Vite then uses "production"); Vitest sets it to "test",
    // which would make Vite treat the build as a development build.
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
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
    }

    const bundle = await readFile(join(outDir, "chatpop", "index.js"), "utf8");
    expect(bundle).toContain("rejectUntilTurnstileIsImplemented");
    expect(bundle).not.toMatch(/isLoopbackHost|isDevelopmentStubEnabled|token\.length > 0/);

    // Serve the built Worker as deployed and try to create a session from localhost.
    const built = JSON.parse(await readFile(join(outDir, "chatpop", "wrangler.json"), "utf8"));
    await withTestSecret(async () => {
      const server = createTestHarness({
        root: join(outDir, "chatpop"),
        workers: [{ config: { ...built, assets: undefined } }],
      });
      await server.listen();
      try {
        // Absolute URL: the Worker sees a loopback host, the one place the stub would answer.
        const res = await server.fetch(
          "http://localhost/api/session",
          createSessionRequest("http://localhost"),
        );
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "turnstile_failed" });
      } finally {
        await server.close();
      }
    });
  });
});
