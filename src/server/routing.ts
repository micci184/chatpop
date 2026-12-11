/**
 * Paths owned by the Worker. Keep in sync with `assets.run_worker_first` in wrangler.jsonc.
 * `/ws` is reserved for the WebSocket endpoint implemented by later issues.
 */
export function isWorkerPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/") || pathname === "/ws";
}
