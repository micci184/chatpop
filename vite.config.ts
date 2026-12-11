import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { devDocumentHeaders, renderHeadersFile } from "./src/server/security/headers";

/**
 * Security headers (I-22, docs/security-headers.md), all generated from src/server/security/headers.ts:
 * - build: emits `_headers` into the client output, which Workers Static Assets apply to every response
 *   they serve without running the Worker (the SPA shell and assets);
 * - dev server: the relaxed development policy (`'unsafe-inline'` for Vite's HMR preamble and injected
 *   styles) on responses Vite serves itself. It is never part of a build.
 */
function securityHeaders(): Plugin {
  return {
    name: "chatpop:security-headers",
    configureServer(server) {
      const headers = devDocumentHeaders();
      server.middlewares.use((_req, res, next) => {
        for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
        next();
      });
    },
    generateBundle() {
      if (this.environment.name !== "client") return;
      this.emitFile({ type: "asset", fileName: "_headers", source: renderHeadersFile() });
    },
  };
}

// The Cloudflare plugin runs the Worker in workerd during `vite dev`,
// so the SPA and the API share one origin locally as they do in production.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), securityHeaders()],
});
