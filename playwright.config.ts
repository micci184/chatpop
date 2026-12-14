import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL, E2E_PORT, E2E_SERVER_ENV, localDevVarsProblem } from "./tests/e2e/env";

// Fail fast with the reason rather than letting every test time out (see `localDevVarsProblem`).
const devVarsProblem = localDevVarsProblem(process.cwd());
if (devVarsProblem !== null) throw new Error(devVarsProblem);

/**
 * End-to-end tests (I-23): real browsers against the real SPA + Worker + Coordinator DO, served by the
 * Vite dev server (`@cloudflare/vite-plugin` runs the Worker in workerd on the same origin).
 *
 * - The dev server, not `vite preview`: production builds drop the Turnstile test sitekey and refuse the
 *   test secret by design (src/server/security/human-verification.ts), and CI has no real keys.
 * - Secrets are fixed test values passed through the environment (tests/e2e/env.ts), so CI needs no
 *   secrets. Wrangler ignores the environment while a `.dev.vars` exists, so the run refuses to start
 *   then, saying why.
 * - Every user is its own browser context (separate cookie jar = separate anonymous session). Requests to
 *   anything but the local server are aborted; the Turnstile script is replaced by a stub (tests/e2e/fixtures.ts).
 * - One worker, tests in order: every test shares the single Matching Coordinator, so parallel tests would
 *   pair with each other's users.
 */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL: E2E_BASE_URL,
    // The display language follows the browser (I18N-01); the specs use the Japanese copy.
    locale: "ja-JP",
    trace: "retain-on-failure",
  },
  // `pnpm test:e2e` (and CI) run Chromium; `pnpm test:e2e:webkit` runs the same specs in WebKit, Safari's
  // engine, as an opt-in local check (once: `pnpm exec playwright install webkit`).
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    // The local Passport backup database (PASS-03) gets its schema first; applying it again is a no-op.
    command: `pnpm db:migrate:local && pnpm exec vite --port ${E2E_PORT} --strictPort --host localhost`,
    url: `${E2E_BASE_URL}/api/health`,
    env: E2E_SERVER_ENV,
    // Never attach to a developer's own `pnpm dev`: its SESSION_SECRET would not match ours.
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
