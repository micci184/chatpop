import { app } from "./app";
import { isWorkerPath } from "./routing";

export { MatchingCoordinator } from "./durable-objects/matching-coordinator";

export default {
  fetch(request, env, ctx) {
    if (isWorkerPath(new URL(request.url).pathname)) {
      return app.fetch(request, env, ctx);
    }
    // Everything else belongs to the SPA. The asset router normally answers these itself, but it
    // hands some requests to the Worker (non-navigation requests, `vite dev`); serve them from
    // Static Assets so client-side routes still get index.html (`not_found_handling`).
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
