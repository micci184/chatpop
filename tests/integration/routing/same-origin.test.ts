import { fileURLToPath } from "node:url";
import { createTestHarness, experimental_readRawConfig } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WORKER_ROUTES } from "../../../src/server/routing";

// Runs wrangler.jsonc as-is in a local workerd, with the built SPA replaced by a small fixture
// so the test does not depend on a prior `pnpm build`. Requests go through the real
// Workers Static Assets router, so this verifies the routing priority documented in wrangler.jsonc.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const { rawConfig } = experimental_readRawConfig({ config: `${root}wrangler.jsonc` });

const server = createTestHarness({
  root,
  workers: [
    {
      config: {
        ...rawConfig,
        assets: { ...rawConfig.assets, directory: "tests/integration/fixtures/assets" },
      },
    },
  ],
});

beforeAll(async () => {
  await server.listen();
});

afterAll(async () => {
  await server.close();
});

async function expectSpaShell(path: string): Promise<void> {
  const res = await server.fetch(path);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  expect(await res.text()).toContain('data-testid="spa-shell"');
}

// Browser navigations are routed differently from subresource requests (`Sec-Fetch-Mode`),
// so Worker-first paths are checked both ways.
const NAVIGATE = { headers: { "Sec-Fetch-Mode": "navigate", Accept: "text/html" } };

async function expectJson(
  path: string,
  status: number,
  body: unknown,
  init?: Parameters<typeof server.fetch>[1],
): Promise<void> {
  const res = await server.fetch(path, init);
  expect(res.status).toBe(status);
  expect(res.headers.get("content-type")).toContain("application/json");
  expect(await res.json()).toEqual(body);
}

describe("routing configuration", () => {
  it("keeps run_worker_first in sync with the Worker's own routing", () => {
    expect(rawConfig.assets?.run_worker_first).toEqual([...WORKER_ROUTES]);
  });
});

describe("SPA and API on one origin", () => {
  it("serves the SPA shell at the root", async () => {
    await expectSpaShell("/");
  });

  it("falls back to the SPA shell for client-side routes", async () => {
    await expectSpaShell("/chat");
    await expectSpaShell("/some/deep/client-route");
  });

  it("serves the API from the Worker on the same origin", async () => {
    await expectJson("/api/health", 200, { status: "ok" });
  });

  it.each(["/api", "/api/does-not-exist"])(
    "runs the Worker first for %s instead of the SPA fallback",
    async (path) => {
      await expectJson(path, 404, { error: "not_found" });
      await expectJson(path, 404, { error: "not_found" }, NAVIGATE);
    },
  );

  it("runs the Worker first for /ws instead of the SPA fallback", async () => {
    // The WebSocket endpoint is implemented by later issues; until then the Worker answers 404.
    await expectJson("/ws", 404, { error: "not_found" });
    await expectJson("/ws", 404, { error: "not_found" }, NAVIGATE);
  });

  it("serves existing static files as themselves", async () => {
    const res = await server.fetch("/assets/fixture.txt");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("fixture asset");
  });
});
