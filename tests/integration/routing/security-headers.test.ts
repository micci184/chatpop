import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestHarness } from "wrangler";
import {
  API_SECURITY_HEADERS,
  DOCUMENT_SECURITY_HEADERS,
  renderHeadersFile,
} from "../../../src/server/security/headers";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { TURNSTILE_TEST_SECRET_KEYS } from "../../../src/shared/turnstile";

// Builds the app as `pnpm build` does and serves the output through the real Workers Static Assets
// router (Wrangler's test harness), so every response a browser can get in production is checked:
// responses Static Assets serve on their own (`_headers`) and responses the Worker produces.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const SECRETS: Record<string, string> = {
  SESSION_SECRET: "vitest-only-session-secret-not-a-real-key",
  // A test secret makes the production build answer POST /api/session with 500 before any network call.
  TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEYS.pass,
};
const NAVIGATE = { headers: { "Sec-Fetch-Mode": "navigate", Accept: "text/html" } };

let outDir = "";
let devModeOutDir = "";
type Harness = ReturnType<typeof createTestHarness>;
let server: Harness | null = null;
let previousSecrets: Record<string, string | undefined> = {};

/** `vite build` into `dir` with `NODE_ENV` set as given (Vite derives the mode and `import.meta.env.DEV`). */
async function build(dir: string, nodeEnv: "production" | "development"): Promise<void> {
  // Vitest sets NODE_ENV=test, which would make Vite build in development mode (see turnstile-build.test.ts).
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    const builder = await createBuilder({
      root,
      logLevel: "silent",
      environments: {
        client: { build: { outDir: join(dir, "client") } },
        chatpop: { build: { outDir: join(dir, "chatpop") } },
      },
    });
    await builder.buildApp();
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
  }
}

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), "chatpop-headers-"));
  await build(outDir, "production");
  // Development-mode builds (e.g. `NODE_ENV=development pnpm build` for a Turnstile test-sitekey preview)
  // are still builds: they must not contain the dev-server policy either.
  devModeOutDir = await mkdtemp(join(tmpdir(), "chatpop-headers-devmode-"));
  await build(devModeOutDir, "development");
  previousSecrets = Object.fromEntries(Object.keys(SECRETS).map((k) => [k, process.env[k]]));
  Object.assign(process.env, SECRETS);
  const built = JSON.parse(await readFile(join(outDir, "chatpop", "wrangler.json"), "utf8"));
  server = createTestHarness({ root: join(outDir, "chatpop"), workers: [{ config: built }] });
  await server.listen();
}, 120_000);

afterAll(async () => {
  await server?.close();
  for (const [key, value] of Object.entries(previousSecrets)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (outDir) await rm(outDir, { recursive: true, force: true });
  if (devModeOutDir) await rm(devModeOutDir, { recursive: true, force: true });
});

type HarnessResponse = Awaited<ReturnType<Harness["fetch"]>>;

function fetchBuilt(
  path: string,
  init?: Parameters<Harness["fetch"]>[1],
): Promise<HarnessResponse> {
  if (!server) throw new Error("server not started");
  return server.fetch(path, init);
}

function expectHeaders(res: HarnessResponse, headers: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(headers)) {
    expect(res.headers.get(name), name).toBe(value);
  }
}

async function builtFiles(extension: string): Promise<string[]> {
  const assets = join(outDir, "client", "assets");
  return (await readdir(assets)).filter((f) => f.endsWith(extension)).map((f) => `/assets/${f}`);
}

describe("production security headers", () => {
  it("ships no relaxed (development) policy", async () => {
    expect(DOCUMENT_SECURITY_HEADERS["Content-Security-Policy"]).not.toContain("unsafe");
    const worker = await readFile(join(outDir, "chatpop", "index.js"), "utf8");
    expect(worker).not.toContain("unsafe-inline");
    const headersFile = await readFile(join(outDir, "client", "_headers"), "utf8");
    expect(headersFile).toBe(renderHeadersFile());
    expect(headersFile).not.toContain("unsafe");
  });

  it("ships no relaxed policy from a NODE_ENV=development build either", async () => {
    const worker = await readFile(join(devModeOutDir, "chatpop", "index.js"), "utf8");
    expect(worker).not.toContain("unsafe-inline");
    const headersFile = await readFile(join(devModeOutDir, "client", "_headers"), "utf8");
    expect(headersFile).toBe(renderHeadersFile());
  });

  it.each(["/", "/terms", "/privacy", "/contact", "/chat", "/some/deep/client-route", "/ws"])(
    "sends the document headers with the SPA shell at %s",
    async (path) => {
      for (const init of [NAVIGATE, undefined]) {
        const res = await fetchBuilt(path, init);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("text/html");
        expectHeaders(res, DOCUMENT_SECURITY_HEADERS);
        expect(res.headers.get("Cache-Control")).not.toBe("no-store");
        await res.body?.cancel();
      }
    },
  );

  it("sends the document headers with hashed and public assets", async () => {
    const paths = [
      ...(await builtFiles(".js")),
      ...(await builtFiles(".css")),
      ...(await builtFiles(".woff2")),
      "/assets/favicon.svg",
    ];
    expect(paths.some((p) => /\/index-[\w-]+\.js$/.test(p))).toBe(true);
    for (const path of paths) {
      const res = await fetchBuilt(path);
      expect(res.status, path).toBe(200);
      expectHeaders(res, DOCUMENT_SECURITY_HEADERS);
      await res.body?.cancel();
    }
  });

  // PWA-01: the manifest and the installed-app icons come from the build with the document headers.
  it("serves the web app manifest and its icons with their content types", async () => {
    const res = await fetchBuilt("/manifest.webmanifest");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    expectHeaders(res, DOCUMENT_SECURITY_HEADERS);
    const manifest = (await res.json()) as { start_url: string; icons: { src: string }[] };
    expect(manifest.start_url).toBe("/");
    for (const { src } of manifest.icons) {
      const icon = await fetchBuilt(src);
      expect(icon.status, src).toBe(200);
      expect(icon.headers.get("content-type"), src).toBe("image/png");
      expectHeaders(icon, DOCUMENT_SECURITY_HEADERS);
      await icon.body?.cancel();
    }
  });

  it("does not serve the _headers file itself", async () => {
    const res = await fetchBuilt("/_headers");
    expect(await res.text()).not.toContain("Content-Security-Policy");
  });

  it.each([
    ["/api/health", undefined, 200],
    ["/api", undefined, 404],
    ["/api/does-not-exist", NAVIGATE, 404],
    ["/api/session", undefined, 401],
  ] as const)("sends the API headers with %s (%#)", async (path, init, status) => {
    const res = await fetchBuilt(path, init);
    expect(res.status).toBe(status);
    expectHeaders(res, API_SECURITY_HEADERS);
    await res.body?.cancel();
  });

  it("sends the API headers with a 500", async () => {
    const res = await fetchBuilt("http://localhost/api/session", {
      method: "POST",
      headers: { Origin: "http://localhost", "Content-Type": "application/json" },
      body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" }),
    });
    expect(res.status).toBe(500);
    expectHeaders(res, API_SECURITY_HEADERS);
    expect(await res.json()).toEqual({ error: "internal_error" });
  });

  it("sends the API headers with WebSocket upgrade rejections", async () => {
    const forbidden = await fetchBuilt(`/api/ws?v=${PROTOCOL_VERSION}`, {
      headers: { Upgrade: "websocket", Origin: "https://evil.example" },
    });
    expect(forbidden.status).toBe(403);
    expectHeaders(forbidden, API_SECURITY_HEADERS);
    expect(await forbidden.json()).toEqual({ error: "forbidden_origin" });

    const notUpgrade = await fetchBuilt(`http://localhost/api/ws?v=${PROTOCOL_VERSION}`, {
      headers: { Origin: "http://localhost" },
    });
    expect(notUpgrade.status).toBe(426);
    expectHeaders(notUpgrade, API_SECURITY_HEADERS);
    expect(await notUpgrade.json()).toEqual({ error: "upgrade_required" });
  });
});

describe("built SPA against the CSP", () => {
  it("has no inline scripts, styles or event handlers in index.html", async () => {
    const html = await readFile(join(outDir, "client", "index.html"), "utf8");
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attributes = "", body = ""] of scripts) {
      expect(attributes).toMatch(/\bsrc="\/assets\//);
      expect(body.trim()).toBe("");
    }
    expect(html).not.toMatch(/<style\b/i);
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    // Every subresource is same-origin ('self').
    for (const [, url = ""] of html.matchAll(/\s(?:src|href)="([^"]*)"/gi)) {
      expect(url).toMatch(/^\/(?!\/)/);
    }
  });

  it("loads no styles, fonts or images from data: or other origins", async () => {
    for (const path of await builtFiles(".css")) {
      const css = await readFile(join(outDir, "client", path), "utf8");
      for (const [, url = ""] of css.matchAll(/url\(\s*["']?([^"')]*)/gi)) {
        expect(url, path).toMatch(/^\/assets\//);
      }
      expect(css).not.toMatch(/@import/i);
    }
  });
});
