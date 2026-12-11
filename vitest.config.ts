import { defineConfig } from "vitest/config";

// Unit tests run in Node. Worker / Durable Object integration tests
// (Cloudflare Workers Vitest integration) are introduced in I-02.
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
