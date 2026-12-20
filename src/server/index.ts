import { app } from "./app";
import { ONLINE_CACHE_CONTROL } from "./routes/online";
import { isWorkerPath } from "./routing";
import {
  API_SECURITY_HEADERS,
  DOCUMENT_SECURITY_HEADERS,
  withSecurityHeaders,
} from "./security/headers";

const ONLINE_PATH = "/api/online";

function isDevServer(): boolean {
  return typeof __CHATPOP_DEV_SERVER__ !== "undefined" && __CHATPOP_DEV_SERVER__;
}

export { MatchingCoordinator } from "./durable-objects/matching-coordinator";
export { TranslationBudget } from "./durable-objects/translation-budget";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (isWorkerPath(pathname)) {
      const response = await app.fetch(request, env, ctx);
      const secured = withSecurityHeaders(response, API_SECURITY_HEADERS);
      // API responses are `no-store`, except a counted online total (PRESENCE-01): public and the same
      // for everyone, so browsers may reuse it as long as the edge cache does.
      if (pathname === ONLINE_PATH && response.status === 200) {
        secured.headers.set("Cache-Control", ONLINE_CACHE_CONTROL);
      }
      return secured;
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
