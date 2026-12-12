import { defineConfig } from "@playwright/test";
import { E2E_SERVER_ENV, localDevVarsProblem } from "./tests/e2e/env";
import { LOAD_BASE_URL, LOAD_PORT } from "./tests/load/target";

// Fail fast with the reason (see `localDevVarsProblem`): the load clients sign their session cookies
// with the E2E test secret, which a developer's `.dev.vars` would replace on the server.
const devVarsProblem = localDevVarsProblem(process.cwd());
if (devVarsProblem !== null) throw new Error(devVarsProblem);

/**
 * Opt-in local load run (I-24): `pnpm test:load`. Not part of `pnpm test` or CI.
 *
 * Starts its own Vite dev server (Worker + Coordinator DO in local workerd, the same stack as the E2E
 * suite, on its own port) and drives it with many raw WebSocket clients from Node; no browser is
 * launched. The target is always that local server: the run refuses any non-loopback address
 * (tests/load/target.ts). Never point it at a deployed environment.
 *
 * Results are printed and written to `test-results/load/` (git-ignored). Interpretation and recorded
 * results: docs/operations.md.
 */
export default defineConfig({
  testDir: "tests/load",
  testMatch: "**/*.load.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 180_000,
  reporter: "list",
  webServer: {
    command: `pnpm exec vite --port ${LOAD_PORT} --strictPort --host localhost`,
    url: `${LOAD_BASE_URL}/api/health`,
    env: E2E_SERVER_ENV,
    // A fresh server only: a developer's own `pnpm dev` has another SESSION_SECRET.
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
