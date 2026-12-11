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
  markEnded,
  newAttachment,
  parseConnectRequest,
  readSocket,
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
 * Every connection the server ends is first marked ended in its attachment (`markEnded`) and then
 * closed. A socket can linger in `ctx.getWebSockets()` while CLOSING, so restores, frames and late
 * close events skip ended or non-OPEN sockets: the old connection can never act again.
 *
 * Session expiry is enforced by a DO alarm set to the earliest `sessionExpiresAt` of the live sockets,
 * because heartbeats are auto-responded and never wake the object. I-12 multiplexes its queue timeouts
 * and dead-socket sweeps into the same alarm.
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
   * there are none. Ended and non-OPEN sockets are skipped (their connection is over). An OPEN socket
   * whose attachment is unreadable cannot be trusted and is closed (4500) without `endConnection`:
   * nothing can be attributed to it, and I-08's restore treats a pair with a missing side as ended
   * (the partner gets `partner_disconnected`). I-08 rebuilds its queue / pair indices here.
   */
  restoreConnections(): ConnectionAttachment[] {
    const restored: ConnectionAttachment[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const record = readSocket(ws);
      if (record.kind === "live") {
        restored.push(record.attachment);
      } else if (record.kind === "invalid") {
        markEnded(ws);
        safeClose(ws, CloseCode.internalError, "internal_error");
      }
    }
    return restored;
  }

  override async fetch(request: Request): Promise<Response> {
    const session = parseConnectRequest(request);
    if (!session) return Response.json({ error: "not_found" }, { status: 404 });
    const response = this.acceptConnection(session.sessionId, session.expiresAt);
    await this.scheduleExpiryAlarm();
    return response;
  }

  /** Accept a socket for a session the Worker has verified (protocol §1 step 5, §7). */
  private acceptConnection(sessionId: string, sessionExpiresAt: number): Response {
    if (sessionExpiresAt <= Date.now()) return rejectUpgrade("session_invalid");

    // Capacity is enforced here, where every socket is known. Counted from tags, without reading
    // attachments. CLOSING sockets are not counted (they are on their way out), and neither are the
    // session's own sockets: they are replaced below. Hook for I-20: finer admission control.
    const others = this.ctx
      .getWebSockets()
      .filter(
        (ws) => ws.readyState === WebSocket.OPEN && !this.ctx.getTags(ws).includes(sessionId),
      );
    if (others.length >= LIMITS.maxConnections) {
      return rejectUpgrade("server_busy", { retryAfterMs: LIMITS.serverBusyRetryAfterMs });
    }

    // One active connection per session, newest wins (protocol §7).
    for (const old of this.ctx.getWebSockets(sessionId)) {
      this.endConnection(old, "replaced");
      sendFatalAndClose(old, "session_replaced");
    }

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, [sessionId]);
    writeAttachment(server, newAttachment({ sessionId, expiresAt: sessionExpiresAt }));
    this.send(server, { v: PROTOCOL_VERSION, type: "session.ready", sessionExpiresAt });
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Ends every connection whose session has expired (protocol §8), then re-arms for the next one. */
  override async alarm(): Promise<void> {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = this.liveAttachment(ws);
      if (attachment && attachment.sessionExpiresAt <= now) this.expire(ws);
    }
    await this.scheduleExpiryAlarm();
  }

  /** Arm the alarm for the earliest session expiry among live sockets, or clear it if there are none. */
  private async scheduleExpiryAlarm(): Promise<void> {
    let earliest = Number.POSITIVE_INFINITY;
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = this.liveAttachment(ws);
      if (attachment) earliest = Math.min(earliest, attachment.sessionExpiresAt);
    }
    if (Number.isFinite(earliest)) {
      await this.ctx.storage.setAlarm(earliest);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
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
    await this.scheduleExpiryAlarm();
  }

  override async webSocketError(ws: WebSocket, err: unknown): Promise<void> {
    console.error(JSON.stringify({ event: "ws_error", category: errorCategory(err) }));
    this.endConnection(ws, "error");
    await this.scheduleExpiryAlarm();
  }

  private receive(ws: WebSocket, message: string | ArrayBuffer): void {
    // Frames from a connection that is over (replaced, expired, closing) are ignored.
    if (ws.readyState !== WebSocket.OPEN) return;
    const record = readSocket(ws);
    if (record.kind === "ended") return;
    if (record.kind === "invalid") {
      markEnded(ws);
      safeClose(ws, CloseCode.internalError, "internal_error");
      return;
    }
    const { attachment } = record;
    if (attachment.sessionExpiresAt <= Date.now()) {
      this.expire(ws);
      return;
    }
    // Hook for I-20: per-session message / frame limits and the malformed-frame threshold (4008).

    // Size (on the raw frame, before JSON.parse), JSON, version and schema checks: shared codec.
    const decoded = decodeClientEvent(message);
    if (!decoded.ok) {
      const { code, ok: _ok, ...details } = decoded;
      if (isFatalErrorCode(code)) {
        this.endConnection(ws, "invalid");
        sendFatalAndClose(ws, code);
      } else {
        this.send(ws, errorEvent(code, details));
      }
      return;
    }
    this.handleEvent(ws, attachment, decoded.event);
  }

  private expire(ws: WebSocket): void {
    this.endConnection(ws, "expired");
    sendFatalAndClose(ws, "session_expired");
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
   * A connection is over (ADR-004): mark its socket ended so nothing acts on it again. Hook for I-08:
   * before marking, remove this connection from the queue or end its chat (partner gets
   * `chat.ended{partner_disconnected}`), using this socket's own attachment. Cleanup must act per
   * socket, never by `sessionId`: a newer connection of the same session may already be live. A no-op
   * for sockets already ended (a replaced or expired socket reports `webSocketClose` later). Must never
   * log identifiers or content.
   */
  private endConnection(ws: WebSocket, _cause: ConnectionEndCause): void {
    if (readSocket(ws).kind === "ended") return;
    // Nothing else to release until matching exists (I-08).
    markEnded(ws);
  }

  /** The attachment of a live connection: OPEN socket, not ended, readable. */
  private liveAttachment(ws: WebSocket): ConnectionAttachment | null {
    if (ws.readyState !== WebSocket.OPEN) return null;
    const record = readSocket(ws);
    return record.kind === "live" ? record.attachment : null;
  }

  private send(ws: WebSocket, event: ServerEvent): void {
    safeSend(ws, encodeEvent(event));
  }
}
