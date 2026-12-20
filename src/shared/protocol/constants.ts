/**
 * Wire-level constants of the chatpop WebSocket protocol. See docs/protocol.md.
 */

/**
 * Protocol version carried as `v` in every frame and as `?v=` on the WebSocket URL.
 * Any change to the wire format (new event, new field, changed meaning) bumps it.
 */
export const PROTOCOL_VERSION = 12 as const;
export type ProtocolVersion = typeof PROTOCOL_VERSION;

/** Same-origin API paths. */
export const API_PATHS = {
  session: "/api/session",
  online: "/api/online",
  websocket: "/api/ws",
  translate: "/api/translate",
} as const;

/**
 * The only query the WebSocket upgrade accepts, byte for byte (docs/protocol.md §2): anything else — an
 * extra or repeated parameter, another encoding — is rejected with `unsupported_version` and close `4000`,
 * which tells the client to reload. Build the URL with {@link websocketUrl}; never append parameters.
 */
export const WEBSOCKET_QUERY = `?v=${PROTOCOL_VERSION}` as const;

/**
 * The WebSocket URL for a page at `location` (same origin, `wss:` on HTTPS, `ws:` on plain HTTP):
 * `wss://<host>/api/ws?v=5`. Takes only the scheme and host, so no path, query or fragment of the page
 * can leak into the upgrade URL.
 */
export function websocketUrl(location: {
  readonly protocol: string;
  readonly host: string;
}): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}${API_PATHS.websocket}${WEBSOCKET_QUERY}`;
}

/**
 * Heartbeat frames. The Coordinator DO registers this exact pair with
 * `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME))`,
 * so pings are answered by the runtime without waking a hibernated object.
 * Auto-response matches the request byte-for-byte: clients must send PING_FRAME verbatim.
 */
export const PING_FRAME = `{"v":${PROTOCOL_VERSION},"type":"ping"}`;
export const PONG_FRAME = `{"v":${PROTOCOL_VERSION},"type":"pong"}`;

/**
 * WebSocket close codes used by the server (4000–4999 is the application range).
 * A fatal `error` event is sent immediately before the matching close (except `internalError`).
 * Browsers hide the HTTP status of a failed handshake, so connection-time rejections are also
 * delivered this way: the Worker accepts the upgrade, sends the fatal `error` and closes.
 */
export const CloseCode = {
  /** Client-initiated close, or the server ending a connection without fault. */
  normal: 1000,
  /** Unsupported protocol version. */
  protocolError: 4000,
  /** Repeated malformed or rejected events (`LIMITS.violationRate`, I-20). */
  policyViolation: 4008,
  /** A newer connection for the same session took over (multi-tab policy). */
  sessionReplaced: 4009,
  /** No valid session (missing, unknown, tampered or expired); the client must re-verify (Turnstile). */
  sessionInvalid: 4401,
  /** Too many connections, or connection attempts too frequent; retry after `retryAfterMs`. */
  serverBusy: 4429,
  /** Unexpected server failure. Sent without a preceding `error` frame. */
  internalError: 4500,
  /** Emergency stop or maintenance: the service is not accepting connections. */
  serviceUnavailable: 4503,
} as const;
export type CloseCode = (typeof CloseCode)[keyof typeof CloseCode];
