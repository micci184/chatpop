/**
 * Paths owned by the Worker, in `assets.run_worker_first` syntax. wrangler.jsonc must list exactly
 * these patterns (enforced by tests/integration/routing/same-origin.test.ts).
 *
 * Everything the Worker serves lives under `/api`, including the WebSocket endpoint `/api/ws`
 * (docs/protocol.md §2, `API_PATHS.websocket`).
 */
export const WORKER_ROUTES = ["/api", "/api/*"] as const;

/** Whether `pathname` matches one of {@link WORKER_ROUTES} (exact match, or prefix for `/*`). */
export function isWorkerPath(pathname: string): boolean {
  return WORKER_ROUTES.some((route) =>
    route.endsWith("/*") ? pathname.startsWith(route.slice(0, -1)) : pathname === route,
  );
}
