import { LIMITS } from "../../../config/limits";
import {
  decodeServerEvent,
  encodeEvent,
  FATAL_ERROR_CLOSE_CODES,
  type FatalErrorCode,
  isFatalErrorCode,
  PING_FRAME,
  PONG_FRAME,
  websocketUrl,
} from "../../../shared/protocol";
import type { ClientEvent, ServerEvent } from "../../../shared/types";

/**
 * How a connection ended without the client asking for it (docs/protocol.md §6):
 * - `fatal`: a fatal `error` frame (or, if that frame was lost, its close code alone).
 * - `lost`: anything else: close 1006 / 4500 / other codes, a socket error, a missed pong, the
 *   browser going offline, or a frame the client cannot decode. The queue entry or chat is over.
 */
export type ConnectionEnd =
  | { type: "fatal"; code: FatalErrorCode; retryAfterMs?: number | undefined }
  | { type: "lost" };

/** Server events other than `pong` and fatal errors, which the connection handles itself. */
export type ConnectionEvent = ServerEvent;

export interface ConnectionOptions {
  /** The socket is open; `queue.join` may be sent right away (protocol §1 step 5). */
  onOpen?: () => void;
  /** A decoded, schema-valid server event. Never `pong`, never a fatal `error`. */
  onEvent: (event: ConnectionEvent) => void;
  /** Called at most once, and never after `close()`. */
  onEnd: (end: ConnectionEnd) => void;
  /** Test seam. Defaults to `new WebSocket(url)` on the shared `/api/ws?v=1` URL. */
  createSocket?: ((url: string) => WebSocket) | undefined;
}

export interface Connection {
  /** Sends one event if the socket is open; returns whether it was handed to the socket. */
  send: (event: ClientEvent) => boolean;
  /** Closes the socket (1000) without calling `onEnd`. */
  close: () => void;
  /** Whether events can be sent now. */
  readonly isOpen: boolean;
}

/** Close code → fatal error code, for a close whose `error` frame never arrived. */
const FATAL_BY_CLOSE_CODE = new Map<number, FatalErrorCode>();
for (const [code, close] of Object.entries(FATAL_ERROR_CLOSE_CODES) as [FatalErrorCode, number][]) {
  // 4401 is shared by session_invalid / session_expired; both mean "verify again".
  if (!FATAL_BY_CLOSE_CODE.has(close)) FATAL_BY_CLOSE_CODE.set(close, code);
}

/**
 * One WebSocket to `/api/ws?v=1` (always built by `websocketUrl`, never by hand) with the
 * protocol's client duties: decode every frame with the shared schemas, heartbeat with the exact
 * `PING_FRAME` (lost if no pong within `LIMITS.pongTimeoutMs`), treat fatal errors and close codes
 * as the end of the connection, and never reconnect by itself. Frames, bodies and codes are never
 * logged.
 */
export function openConnection({
  onOpen,
  onEvent,
  onEnd,
  createSocket = (url) => new WebSocket(url),
}: ConnectionOptions): Connection {
  let opened = false;
  let finished = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;

  const socket = createSocket(websocketUrl(window.location));

  const stop = () => {
    finished = true;
    if (pingTimer !== null) clearInterval(pingTimer);
    if (pongTimer !== null) clearTimeout(pongTimer);
    pingTimer = null;
    pongTimer = null;
    window.removeEventListener("offline", onOffline);
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close(1000);
    } catch {
      // Already closing or closed.
    }
  };

  const finish = (end: ConnectionEnd) => {
    if (finished) return;
    stop();
    onEnd(end);
  };

  function onOffline() {
    finish({ type: "lost" });
  }

  const ping = () => {
    try {
      socket.send(PING_FRAME);
    } catch {
      finish({ type: "lost" });
      return;
    }
    pongTimer ??= setTimeout(() => finish({ type: "lost" }), LIMITS.pongTimeoutMs);
  };

  socket.onopen = () => {
    if (finished) return;
    opened = true;
    pingTimer = setInterval(ping, LIMITS.pingIntervalMs);
    onOpen?.();
  };

  socket.onmessage = (message: MessageEvent) => {
    if (finished) return;
    const data: unknown = message.data;
    if (data === PONG_FRAME) {
      if (pongTimer !== null) clearTimeout(pongTimer);
      pongTimer = null;
      return;
    }
    if (typeof data !== "string") {
      finish({ type: "lost" });
      return;
    }
    const decoded = decodeServerEvent(data);
    if (!decoded.ok) {
      // A frame we cannot read means the client and server disagree; only a newer `v` says why.
      finish(
        decoded.code === "unsupported_version"
          ? { type: "fatal", code: "unsupported_version" }
          : { type: "lost" },
      );
      return;
    }
    const event = decoded.event;
    if (event.type === "pong") {
      if (pongTimer !== null) clearTimeout(pongTimer);
      pongTimer = null;
      return;
    }
    if (event.type === "error" && isFatalErrorCode(event.code)) {
      finish({ type: "fatal", code: event.code, retryAfterMs: event.retryAfterMs });
      return;
    }
    onEvent(event);
  };

  socket.onclose = (close: CloseEvent) => {
    const code = FATAL_BY_CLOSE_CODE.get(close.code);
    finish(
      code === undefined
        ? { type: "lost" }
        : code === "server_busy"
          ? { type: "fatal", code, retryAfterMs: LIMITS.serverBusyRetryAfterMs }
          : { type: "fatal", code },
    );
  };
  socket.onerror = () => finish({ type: "lost" });
  window.addEventListener("offline", onOffline);

  return {
    send(event) {
      if (!opened || finished) return false;
      try {
        socket.send(encodeEvent(event));
        return true;
      } catch {
        finish({ type: "lost" });
        return false;
      }
    },
    close() {
      if (!finished) stop();
    },
    get isOpen() {
      return opened && !finished;
    },
  };
}
