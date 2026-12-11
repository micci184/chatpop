import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../../config/limits";
import {
  CloseCode,
  decodeClientEvent,
  encodeEvent,
  isFatalErrorCode,
  PING_FRAME,
  PONG_FRAME,
  PROTOCOL_VERSION,
} from "../../shared/protocol";
import type { ClientEvent, ServerEvent } from "../../shared/types";
import { errorCategory } from "../error-category";
import {
  errorEvent,
  rejectUpgrade,
  safeClose,
  safeSend,
  sendFatalAndClose,
} from "../transport/frames";
import {
  type ConnectionAttachment,
  newAttachment,
  parseConnectRequest,
  readAttachment,
  writeAttachment,
} from "./connection";

/**
 * Why a connection ended. Every cause is a real connection loss (ADR-004): the queue entry or chat
 * ends. Hibernation is not a cause — sockets survive it and are restored in the constructor.
 */
export type ConnectionEndCause = "closed" | "error" | "replaced" | "expired" | "invalid";

/**
 * Matching Coordinator Durable Object (SQLite-backed, plan §4 / §4.1).
 *
 * The MVP uses a single instance that owns the waiting queue, active pairs and every WebSocket.
 * I-07 implements the transport: Hibernation API accept, heartbeat auto-response, per-socket
 * attachments restored after hibernation, the one-connection-per-session policy, frame validation
 * and connection cleanup. Matching itself is I-08 (`handleEvent` / `endConnection` are its hooks).
 *
 * Hibernation vs. connection loss: when the runtime evicts this object while sockets are open
 * (hibernation), the sockets stay connected and the next event re-runs the constructor, which restores
 * state from `ctx.getWebSockets()` + attachments and changes nothing on the wire. A closed or failed
 * socket instead arrives as `webSocketClose` / `webSocketError` and ends that connection. A deploy or
 * a DO restart disconnects every socket (clients see a non-4xxx close, protocol §6); nothing is resumed.
 *
 * Never store or log chat message bodies, tokens, cookies, secrets or raw IPs in this object's
 * storage, WebSocket attachments or logs.
 */
export class MatchingCoordinator extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered by the runtime without waking a hibernated object (protocol §3 "Heartbeat").
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME));
    this.restoreConnections();
  }

  /**
   * Rebuild in-memory state from the sockets that survived hibernation (ADR-003). Runs on every
   * construction: after a wake-up the sockets are still open and keep their state; on a fresh start
   * there are none. A socket whose attachment is unreadable cannot be trusted and is closed (4500).
   * I-08 rebuilds its queue / pair indices here from the validated attachments.
   */
  restoreConnections(): ConnectionAttachment[] {
    const restored: ConnectionAttachment[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = readAttachment(ws);
      if (attachment) {
        restored.push(attachment);
      } else {
        safeClose(ws, CloseCode.internalError, "internal_error");
      }
    }
    return restored;
  }

  override async fetch(request: Request): Promise<Response> {
    const session = parseConnectRequest(request);
    if (!session) return Response.json({ error: "not_found" }, { status: 404 });
    return this.acceptConnection(session.sessionId, session.expiresAt);
  }

  /** Accept a socket for a session the Worker has verified (protocol §1 step 5, §7). */
  private acceptConnection(sessionId: string, sessionExpiresAt: number): Response {
    const now = Date.now();
    if (sessionExpiresAt <= now) return rejectUpgrade("session_invalid");

    const others = this.openSockets().filter((ws) => readAttachment(ws)?.sessionId !== sessionId);
    // Hook for I-20: emergency stop and finer admission control. Capacity is enforced here, where
    // every socket is known. The session's own older sockets do not count: they are replaced below.
    if (others.length >= LIMITS.maxConnections) {
      return rejectUpgrade("server_busy", { retryAfterMs: LIMITS.serverBusyRetryAfterMs });
    }

    // One active connection per session, newest wins (protocol §7).
    for (const old of this.ctx.getWebSockets(sessionId)) {
      sendFatalAndClose(old, "session_replaced");
      this.endConnection(old, "replaced");
    }

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, [sessionId]);
    writeAttachment(server, newAttachment({ sessionId, expiresAt: sessionExpiresAt }));
    this.send(server, { v: PROTOCOL_VERSION, type: "session.ready", sessionExpiresAt });
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    try {
      this.receive(ws, message);
    } catch (err) {
      // Never log the frame: it may carry message text.
      console.error(JSON.stringify({ event: "ws_message_failed", category: errorCategory(err) }));
      this.send(ws, errorEvent("internal_error"));
    }
  }

  override async webSocketClose(ws: WebSocket, _code: number, _reason: string): Promise<void> {
    this.endConnection(ws, "closed");
    // Complete the closing handshake (a no-op when the runtime already replied).
    safeClose(ws, CloseCode.normal, "closed");
  }

  override async webSocketError(ws: WebSocket, err: unknown): Promise<void> {
    console.error(JSON.stringify({ event: "ws_error", category: errorCategory(err) }));
    this.endConnection(ws, "error");
  }

  private receive(ws: WebSocket, message: string | ArrayBuffer): void {
    const attachment = readAttachment(ws);
    if (!attachment) {
      this.endConnection(ws, "invalid");
      safeClose(ws, CloseCode.internalError, "internal_error");
      return;
    }
    const now = Date.now();
    if (attachment.sessionExpiresAt <= now) {
      sendFatalAndClose(ws, "session_expired");
      this.endConnection(ws, "expired");
      return;
    }
    // Hook for I-20: per-session message / frame limits and the malformed-frame threshold (4008).

    // Size (on the raw frame, before JSON.parse), JSON, version and schema checks: shared codec.
    const decoded = decodeClientEvent(message);
    if (!decoded.ok) {
      const { code, ok: _ok, ...details } = decoded;
      if (isFatalErrorCode(code)) {
        sendFatalAndClose(ws, code);
        this.endConnection(ws, "invalid");
      } else {
        this.send(ws, errorEvent(code, details));
      }
      return;
    }
    this.handleEvent(ws, attachment, decoded.event);
  }

  /**
   * Dispatch a decoded event (protocol §5). Matching is I-08: until then no event changes state, and
   * each is answered as the protocol answers it for a connection that has no queue entry or match.
   */
  private handleEvent(ws: WebSocket, _attachment: ConnectionAttachment, event: ClientEvent): void {
    switch (event.type) {
      case "ping":
        // A ping that is not byte-identical to PING_FRAME reaches the object; answer it ourselves.
        safeSend(ws, PONG_FRAME);
        return;
      case "queue.join":
      case "queue.cancel":
        // TODO(I-08): queueing. Not available yet, so the event is not allowed in any state.
        this.send(ws, errorEvent("invalid_state", { rejected: event.type }));
        return;
      case "chat.send":
      case "chat.typing":
      case "chat.leave":
      case "chat.block":
      case "chat.report":
        // Rule 1: without a current or last match there is no target match. I-08 adds pairs.
        this.send(
          ws,
          errorEvent(
            "stale_match",
            event.type === "chat.send"
              ? { rejected: event.type, clientMsgId: event.clientMsgId }
              : { rejected: event.type },
          ),
        );
        return;
    }
  }

  /**
   * A connection is over (ADR-004). Hook for I-08: remove the session from the queue or end its chat
   * (partner gets `chat.ended{partner_disconnected}`). Must be idempotent: a replaced or expired socket
   * also reports `webSocketClose` later. Must never log identifiers or content.
   */
  private endConnection(_ws: WebSocket, _cause: ConnectionEndCause): void {
    // Nothing to release until matching exists (I-08).
  }

  private openSockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private send(ws: WebSocket, event: ServerEvent): void {
    safeSend(ws, encodeEvent(event));
  }
}
