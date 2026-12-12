import { CloseCode, FATAL_ERROR_CLOSE_CODES, PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { ServerEventSchema } from "../../../src/shared/schemas";
import type { ClientEvent, ServerEvent } from "../../../src/shared/types";

type Handler<E> = ((event: E) => void) | null;

/**
 * Stand-in for the browser WebSocket in component tests. The test plays the server: `open()`,
 * `receive(event)` (validated against the shared schema, like real frames), `serverClose(code)`.
 * Frames the client sent are in `sent` (raw) and `events()` (parsed, without pings).
 */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];

  /** The most recently created socket. */
  static get last(): FakeWebSocket {
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("no socket was opened");
    return socket;
  }

  static reset() {
    FakeWebSocket.instances = [];
  }

  readonly url: string;
  readyState = 0;
  sent: string[] = [];
  closedByClient: number | null = null;
  onopen: Handler<Event> = null;
  onmessage: Handler<MessageEvent> = null;
  onclose: Handler<CloseEvent> = null;
  onerror: Handler<Event> = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    if (this.readyState !== 1) throw new Error("socket is not open");
    this.sent.push(data);
  }

  close(code = 1000) {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.closedByClient = code;
  }

  /** Parsed client events, without heartbeat pings. */
  events(): ClientEvent[] {
    return this.sent.map((raw) => JSON.parse(raw) as ClientEvent).filter((e) => e.type !== "ping");
  }

  types(): string[] {
    return this.events().map((e) => e.type);
  }

  open() {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }

  receive(event: ServerEvent) {
    this.receiveRaw(JSON.stringify(ServerEventSchema.parse(event)));
  }

  receiveRaw(data: string) {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  /** The server closes, optionally after the fatal error frame that belongs to `code`. */
  serverClose(code: number = 1006) {
    this.readyState = 3;
    this.onclose?.(new CloseEvent("close", { code }));
  }

  /** A fatal error frame followed by its close code, as the server does (protocol §6). */
  fatal(code: keyof typeof FATAL_ERROR_CLOSE_CODES, retryAfterMs?: number) {
    const event: ServerEvent = { v: PROTOCOL_VERSION, type: "error", code, fatal: true };
    if (retryAfterMs !== undefined) event.retryAfterMs = retryAfterMs;
    this.receive(event);
    this.serverClose(FATAL_ERROR_CLOSE_CODES[code] ?? CloseCode.internalError);
  }
}
