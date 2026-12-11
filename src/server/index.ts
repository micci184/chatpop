import { app } from "./app";
import { isWorkerPath } from "./routing";
import {
  API_SECURITY_HEADERS,
  DOCUMENT_SECURITY_HEADERS,
  devDocumentHeaders,
  withSecurityHeaders,
} from "./security/headers";

export { MatchingCoordinator } from "./durable-objects/matching-coordinator";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (isWorkerPath(pathname)) {
      return withSecurityHeaders(await app.fetch(request, env, ctx), API_SECURITY_HEADERS);
    }
    // Everything else belongs to the SPA. The asset router normally answers these itself, but some
    // requests reach the Worker anyway (e.g. client-side routes under `vite dev`); serve them from
    // Static Assets so client-side routes still get index.html (`not_found_handling`).
    // Under `vite dev` that HTML comes from the Vite dev server (inline React Refresh preamble), so it
    // gets the relaxed development policy; `vite build` folds `import.meta.env.DEV` to `false`.
    const headers = import.meta.env.DEV ? devDocumentHeaders() : DOCUMENT_SECURITY_HEADERS;
    return withSecurityHeaders(await env.ASSETS.fetch(request), headers);
  },
} satisfies ExportedHandler<Env>;
