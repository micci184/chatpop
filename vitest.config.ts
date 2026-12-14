import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// POP Passport backup schema (PASS-03): applied to the local D1 of every Workers test file by
// tests/integration/workerd/setup.ts, from the same files Wrangler applies to a real database.
const passportMigrations = await readD1Migrations("./migrations/passport");

export default defineConfig({
  test: {
    projects: [
      {
        // Pure logic tests run in Node.
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          exclude: ["tests/unit/client/**"],
          environment: "node",
        },
      },
      {
        // React component tests (render, keyboard, focus) run in happy-dom.
        plugins: [react()],
        test: {
          name: "client",
          include: ["tests/unit/client/**/*.test.{ts,tsx}"],
          environment: "happy-dom",
          setupFiles: ["tests/unit/client/setup.ts"],
          // CSS imports are stubbed out by default; keep theme.css so the contrast test can read the
          // token values (`?raw`) from their single source.
          css: { include: [/public\/assets\/theme\.css/, /examples\/themes\/.*\.css/] },
        },
      },
      {
        // Request routing through the real Workers Static Assets router (SPA fallback vs. Worker-first
        // paths). Runs in Node and drives a local workerd via Wrangler's test harness, because the
        // Workers Vitest integration dispatches to the Worker directly and bypasses asset routing.
        test: {
          name: "integration:routing",
          include: ["tests/integration/routing/**/*.test.ts"],
          environment: "node",
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        // Worker and Durable Object tests run inside workerd (Cloudflare Workers Vitest integration),
        // using the bindings and migrations declared in wrangler.jsonc. The built SPA is replaced by a
        // small fixture so the tests do not depend on a prior `pnpm build`.
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              assets: { directory: "./tests/integration/fixtures/assets" },
              bindings: { TEST_PASSPORT_MIGRATIONS: passportMigrations },
            },
          }),
        ],
        test: {
          name: "integration:workers",
          include: ["tests/integration/workerd/**/*.test.ts"],
          setupFiles: ["tests/integration/workerd/setup.ts"],
        },
      },
    ],
  },
});
