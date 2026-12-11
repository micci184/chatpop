import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Unit tests run in Node. Component tests opt into a DOM with a
// `// @vitest-environment happy-dom` docblock at the top of the file.
// Worker / Durable Object integration tests (Cloudflare Workers Vitest integration) are introduced in I-02.
export default defineConfig({
  plugins: [react()],
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
