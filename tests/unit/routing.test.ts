import { describe, expect, it } from "vitest";
import { isWorkerPath } from "../../src/server/routing";

describe("isWorkerPath", () => {
  it.each(["/api", "/api/", "/api/health", "/api/a/b", "/ws"])(
    "routes %s to the Worker",
    (path) => {
      expect(isWorkerPath(path)).toBe(true);
    },
  );

  it.each(["/", "/chat", "/apix", "/api-docs", "/wss", "/ws/", "/ws/x", "/assets/index.js"])(
    "leaves %s to the SPA",
    (path) => {
      expect(isWorkerPath(path)).toBe(false);
    },
  );
});
