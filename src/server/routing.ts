/**
 * Paths owned by the Worker, in `assets.run_worker_first` syntax. wrangler.jsonc must list exactly
 * these patterns (enforced by tests/integration/routing/same-origin.test.ts).
 *
 * `/ws` is reserved for the WebSocket endpoint implemented by later issues. Clients must connect to
 * `/ws` exactly: `/ws/` or `/ws/x` (any extra path segment) are SPA paths, not the endpoint.
 */
export const WORKER_ROUTES = ["/api", "/api/*", "/ws"] as const;

/** Whether `pathname` matches one of {@link WORKER_ROUTES} (exact match, or prefix for `/*`). */
export function isWorkerPath(pathname: string): boolean {
  return WORKER_ROUTES.some((route) =>
    route.endsWith("/*") ? pathname.startsWith(route.slice(0, -1)) : pathname === route,
  );
}
