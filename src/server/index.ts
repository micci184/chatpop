import { app } from "./app";
import { isWorkerPath } from "./routing";
import {
  API_SECURITY_HEADERS,
  DOCUMENT_SECURITY_HEADERS,
  withSecurityHeaders,
} from "./security/headers";

function isDevServer(): boolean {
  return typeof __CHATPOP_DEV_SERVER__ !== "undefined" && __CHATPOP_DEV_SERVER__;
}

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
    const shell = await env.ASSETS.fetch(request);
    // Under `vite dev` that HTML comes from the Vite dev server (inline React Refresh preamble) and gets
    // the relaxed development policy from the dev-server middleware in vite.config.ts, so the Worker
    // leaves it alone. Gated on the dev server itself, not on `import.meta.env.DEV` (which follows
    // NODE_ENV): every `vite build`, even with `NODE_ENV=development`, folds this to `false`.
    if (isDevServer()) return shell;
    return withSecurityHeaders(shell, DOCUMENT_SECURITY_HEADERS);
  },
} satisfies ExportedHandler<Env>;
