/**
 * Origin allow list for state-changing and credentialed endpoints (`POST /api/session`; the WebSocket
 * upgrade in I-07). chatpop serves the SPA and the API from one origin (ADR-001), so the allow list is
 * exactly the origin the request was sent to: a cross-site page cannot make a browser send a request to
 * chatpop with chatpop's own Origin. A missing, `null` or different Origin is rejected.
 */
export function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  return origin === new URL(request.url).origin;
}
