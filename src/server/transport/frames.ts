import {
  CloseCode,
  encodeEvent,
  FATAL_ERROR_CLOSE_CODES,
  type FatalErrorCode,
  isFatalErrorCode,
  PROTOCOL_VERSION,
} from "../../shared/protocol";
import type { ClientEventType, ErrorEvent, ProtocolErrorCode } from "../../shared/types";

/**
 * Server-side helpers for `error` frames and closes (docs/protocol.md §6), shared by the Worker's
 * upgrade route and the Coordinator DO. Close reasons are the error code only, never details.
 */

export interface ErrorDetails {
  rejected?: ClientEventType;
  clientMsgId?: string;
  clientReactionId?: string;
  retryAfterMs?: number;
}

/** An `error` event with `fatal` derived from the code, as `ErrorEventSchema` requires. */
export function errorEvent(code: ProtocolErrorCode, details: ErrorDetails = {}): ErrorEvent {
  return { v: PROTOCOL_VERSION, type: "error", code, fatal: isFatalErrorCode(code), ...details };
}

/** `send` that ignores sockets that are already closing or gone. */
export function safeSend(ws: WebSocket, frame: string): void {
  try {
    ws.send(frame);
  } catch {
    // The peer is gone; webSocketClose / webSocketError does the cleanup.
  }
}

/** `close` that ignores sockets that are already closed. */
export function safeClose(ws: WebSocket, code: number, reason: string): void {
  try {
    ws.close(code, reason);
  } catch {
    // Already closed.
  }
}

/** Send a fatal `error` frame and close with the code the protocol assigns to it. */
export function sendFatalAndClose(
  ws: WebSocket,
  code: FatalErrorCode,
  details: ErrorDetails = {},
): void {
  safeSend(ws, encodeEvent(errorEvent(code, details)));
  safeClose(ws, FATAL_ERROR_CLOSE_CODES[code], code);
}

/**
 * Answer an upgrade with a socket that only carries the rejection: one fatal `error` frame, then the
 * matching close (`fatal` given), or a bare close `4500` for server faults (`null`). Browsers hide the
 * HTTP status of failed handshakes, so this is how the client learns why (protocol §2 "Rejected upgrades").
 * The socket is a plain `WebSocketPair`, not a hibernatable one: nothing reaches the DO.
 */
export function rejectUpgrade(fatal: FatalErrorCode | null, details: ErrorDetails = {}): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  if (fatal === null) {
    safeClose(server, CloseCode.internalError, "internal_error");
  } else {
    sendFatalAndClose(server, fatal, details);
  }
  return new Response(null, { status: 101, webSocket: client });
}
