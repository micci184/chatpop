/**
 * Wire-level constants of the chatpop WebSocket protocol. See docs/protocol.md.
 */

/**
 * Protocol version carried as `v` in every frame and as `?v=` on the WebSocket URL.
 * Any change to the wire format (new event, new field, changed meaning) bumps it.
 */
export const PROTOCOL_VERSION = 1 as const;
export type ProtocolVersion = typeof PROTOCOL_VERSION;

/** Same-origin API paths. */
export const API_PATHS = {
  session: "/api/session",
  websocket: "/api/ws",
} as const;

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
  /** Unsupported protocol version or repeated malformed frames. */
  protocolError: 4000,
  /** Abuse (e.g. sustained rate-limit violations); threshold owned by I-20. */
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
