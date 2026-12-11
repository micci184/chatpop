import { csp, DOCUMENT_CSP_DIRECTIVES, DOCUMENT_SECURITY_HEADERS, type HeaderMap } from "./headers";

/**
 * Development only (`pnpm dev`): Vite serves the SPA with an inline React Refresh preamble and injects CSS
 * as `<style>` elements, so scripts and styles also need `'unsafe-inline'`. Everything else stays as in
 * production, so Turnstile or a new external resource fails in dev the way it would in production.
 *
 * Never shipped: only vite.config.ts imports this module (dev-server middleware). The Worker never does,
 * so no Worker bundle contains this policy whatever the build mode or NODE_ENV (checked by
 * tests/integration/routing/security-headers.test.ts), and the built `_headers` file is generated from
 * {@link DOCUMENT_SECURITY_HEADERS}.
 */
export function devDocumentHeaders(): HeaderMap {
  const directives = {
    ...DOCUMENT_CSP_DIRECTIVES,
    "script-src": [...DOCUMENT_CSP_DIRECTIVES["script-src"], "'unsafe-inline'"],
    "style-src": [...DOCUMENT_CSP_DIRECTIVES["style-src"], "'unsafe-inline'"],
  };
  return { ...DOCUMENT_SECURITY_HEADERS, "Content-Security-Policy": csp(directives) };
}
