import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ConnectionEnd,
  openConnection,
} from "../../../src/client/features/session/connection";
import { LIMITS } from "../../../src/config/limits";
import { PING_FRAME, PONG_FRAME, PROTOCOL_VERSION as v } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";
import { FakeWebSocket } from "./fake-socket";

function connect() {
  const events: ServerEvent[] = [];
  const ends: ConnectionEnd[] = [];
  const onOpen = vi.fn();
  const connection = openConnection({
    createSocket: (url) => new FakeWebSocket(url) as unknown as WebSocket,
    onOpen,
    onEvent: (event) => events.push(event),
    onEnd: (end) => ends.push(end),
  });
  return { connection, socket: FakeWebSocket.last, events, ends, onOpen };
}

beforeEach(() => {
  FakeWebSocket.reset();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("openConnection", () => {
  it("sends nothing before open, then reports open", () => {
    const { connection, socket, onOpen } = connect();
    expect(connection.isOpen).toBe(false);
    expect(connection.send({ v, type: "queue.join" })).toBe(false);
    socket.open();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(connection.send({ v, type: "queue.join" })).toBe(true);
    expect(socket.sent).toEqual([JSON.stringify({ v, type: "queue.join" })]);
  });

  it("pings with the exact PING_FRAME and stays up while pongs arrive", () => {
    const { socket, ends } = connect();
    socket.open();
    vi.advanceTimersByTime(LIMITS.pingIntervalMs);
    expect(socket.sent).toEqual([PING_FRAME]);
    socket.receiveRaw(PONG_FRAME);
    vi.advanceTimersByTime(LIMITS.pongTimeoutMs);
    expect(ends).toEqual([]);
  });

  it("treats a missing pong as a lost connection and closes the socket", () => {
    const { socket, ends } = connect();
    socket.open();
    vi.advanceTimersByTime(LIMITS.pingIntervalMs + LIMITS.pongTimeoutMs);
    expect(ends).toEqual([{ type: "lost" }]);
    expect(socket.closedByClient).toBe(1000);
  });

  it("passes schema-valid events on and swallows pongs", () => {
    const { socket, events } = connect();
    socket.open();
    socket.receive({ v, type: "session.ready", sessionExpiresAt: 1 });
    socket.receive({ v, type: "pong" });
    expect(events).toEqual([{ v, type: "session.ready", sessionExpiresAt: 1 }]);
  });

  it("ends once on a fatal error frame and ignores the close that follows", () => {
    const { socket, ends, events } = connect();
    socket.open();
    socket.fatal("server_busy", 1234);
    expect(ends).toEqual([{ type: "fatal", code: "server_busy", retryAfterMs: 1234 }]);
    expect(events).toEqual([]);
  });

  it.each([
    [4401, "session_invalid"],
    [4009, "session_replaced"],
    [4503, "service_unavailable"],
    [4000, "unsupported_version"],
    [4008, "policy_violation"],
  ] as const)("maps a bare close %i to %s", (code, expected) => {
    const { socket, ends } = connect();
    socket.serverClose(code);
    expect(ends).toEqual([{ type: "fatal", code: expected }]);
  });

  it.each([1006, 1000, 4500])("treats close %i as lost", (code) => {
    const { socket, ends } = connect();
    socket.open();
    socket.serverClose(code);
    expect(ends).toEqual([{ type: "lost" }]);
  });

  it("treats undecodable frames as lost, and a newer protocol version as outdated", () => {
    const first = connect();
    first.socket.open();
    first.socket.receiveRaw("not json");
    expect(first.ends).toEqual([{ type: "lost" }]);

    const second = connect();
    second.socket.open();
    second.socket.receiveRaw(JSON.stringify({ v: v + 1, type: "session.ready" }));
    expect(second.ends).toEqual([{ type: "fatal", code: "unsupported_version" }]);
  });

  it("ends as lost when the browser goes offline", () => {
    const { socket, ends } = connect();
    socket.open();
    window.dispatchEvent(new Event("offline"));
    expect(ends).toEqual([{ type: "lost" }]);
  });

  it("close() stops heartbeats and never reports an end", () => {
    const { connection, socket, ends } = connect();
    socket.open();
    connection.close();
    expect(connection.isOpen).toBe(false);
    vi.advanceTimersByTime(LIMITS.pingIntervalMs * 3);
    expect(socket.sent).toEqual([]);
    expect(ends).toEqual([]);
  });
});
