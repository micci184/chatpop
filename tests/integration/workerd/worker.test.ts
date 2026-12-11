import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";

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
