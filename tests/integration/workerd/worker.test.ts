import { createExecutionContext, env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import {
  API_SECURITY_HEADERS,
  COMMON_SECURITY_HEADERS,
  devDocumentHeaders,
} from "../../../src/server/security/headers";

// Dispatches straight to the Worker's fetch handler, i.e. what the asset router does for
// `run_worker_first` paths and for requests it does not answer itself.
function fetchWorker(path: string): Promise<Response> {
  return exports.default.fetch(new Request(`https://chatpop.test${path}`));
}

describe("Worker entrypoint", () => {
  it("handles /api/health inside workerd", async () => {
    const res = await fetchWorker("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("answers unknown /api/* paths with a JSON 404", async () => {
    for (const path of ["/api", "/api/does-not-exist", "/api/ws/extra"]) {
      const res = await fetchWorker(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
  });

  it("serves the SPA shell through the ASSETS binding for client-side routes", async () => {
    const res = await fetchWorker("/chat/some-client-route");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain('data-testid="spa-shell"');
  });
});

function expectHeaders(res: Response, headers: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(headers)) expect(res.headers.get(name)).toBe(value);
}

// Production documents are covered against the built output in
// tests/integration/routing/security-headers.test.ts; this project compiles the Worker as a
// development build (`import.meta.env.DEV`), like `pnpm dev`.
describe("security headers on Worker responses", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("adds the API headers (incl. Cache-Control: no-store) to /api/health", async () => {
    const res = await fetchWorker("/api/health");
    expect(res.status).toBe(200);
    expectHeaders(res, API_SECURITY_HEADERS);
  });

  it.each(["/api", "/api/does-not-exist"])(
    "adds the API headers to the JSON 404 for %s",
    async (path) => {
      const res = await fetchWorker(path);
      expect(res.status).toBe(404);
      expectHeaders(res, API_SECURITY_HEADERS);
    },
  );

  it("adds the API headers to a 500 from app.onError and logs only the category", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    // No SESSION_SECRET: readSession throws, and only app.onError answers.
    const bindings = { ...env, SESSION_SECRET: "" } as AppBindings;
    const cookie = "__Host-chatpop_session=secret-cookie-value-must-not-be-logged";
    const request = new Request("https://chatpop.test/api/session", {
      headers: { Cookie: cookie, "CF-Connecting-IP": "203.0.113.7" },
    });
    const res = await worker.fetch(
      request as Request<unknown, IncomingRequestCfProperties>,
      bindings,
      createExecutionContext(),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal_error" });
    expectHeaders(res, API_SECURITY_HEADERS);
    expect(logged.mock.calls).toEqual([
      [JSON.stringify({ event: "unhandled_error", category: "session_secret_misconfigured" })],
    ]);
  });

  it("adds the document headers to the SPA shell served through ASSETS", async () => {
    const res = await fetchWorker("/chat/some-client-route");
    expect(res.status).toBe(200);
    expectHeaders(res, COMMON_SECURITY_HEADERS);
    expect(res.headers.get("Content-Security-Policy")).toBe(
      devDocumentHeaders()["Content-Security-Policy"],
    );
    expect(res.headers.get("Cache-Control")).not.toBe("no-store");
  });
});

describe("Matching Coordinator Durable Object", () => {
  it("resolves the binding to a SQLite-backed MatchingCoordinator", async () => {
    const stub = env.MATCHING_COORDINATOR.getByName("global");

    await runInDurableObject(stub, (instance, state) => {
      expect(instance).toBeInstanceOf(MatchingCoordinator);
      // `storage.sql` is only available to SQLite-backed classes (`new_sqlite_classes`).
      const row = state.storage.sql.exec<{ ok: number }>("SELECT 1 AS ok").one();
      expect(row.ok).toBe(1);
    });
  });

  it("answers requests that are not internal connect requests with a generic 404", async () => {
    const stub = env.MATCHING_COORDINATOR.getByName("global");
    const res = await stub.fetch("https://chatpop.test/");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});
