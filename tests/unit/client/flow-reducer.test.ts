import { describe, expect, it } from "vitest";
import {
  type FlowAction,
  type FlowState,
  flowReducer,
  initialFlowState,
} from "../../../src/client/features/session/flow";
import { LIMITS } from "../../../src/config/limits";
import { PROTOCOL_VERSION as v } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

const MATCH = "7c6b5a4f-3e2d-4c1b-9a0f-8e7d6c5b4a3f";
const NOW = 1_800_000_000_000;

const server = (event: ServerEvent, now = NOW): FlowAction => ({ type: "server", event, now });
const run = (...actions: FlowAction[]): FlowState => actions.reduce(flowReducer, initialFlowState);

const chatting: FlowAction[] = [
  { type: "search" },
  server({ v, type: "queue.waiting", expiresAt: NOW + 1 }),
  server({ v, type: "match.found", matchId: MATCH, partner: {}, endsAt: 300_000, serverNow: 0 }),
  { type: "match_shown", matchId: MATCH },
];

describe("flowReducer", () => {
  it("goes landing → waiting → chat → ended", () => {
    expect(run({ type: "search" })).toEqual({
      screen: "waiting",
      matching: { status: "waiting", cancelling: false },
    });
    expect(run(...chatting)).toMatchObject({ screen: "chat", matchId: MATCH });
    expect(
      run(...chatting, server({ v, type: "chat.ended", matchId: MATCH, reason: "partner_left" })),
    ).toEqual({
      screen: "ended",
      matchId: MATCH,
      reason: "partner_left",
      requeue: "cooldown",
      requeueReadyAt: NOW + LIMITS.requeueCooldownMs,
      safety: { block: "available", report: "available" },
    });
  });

  it("ignores events for another match and match_shown for a stale id", () => {
    const other = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
    const chat = run(...chatting);
    expect(
      flowReducer(chat, server({ v, type: "chat.ended", matchId: other, reason: "left" })),
    ).toBe(chat);
    const matched = run(...chatting.slice(0, 3));
    expect(flowReducer(matched, { type: "match_shown", matchId: other })).toBe(matched);
  });

  it("ends the chat when it ends during the match transition", () => {
    const state = run(
      ...chatting.slice(0, 3),
      server({ v, type: "chat.ended", matchId: MATCH, reason: "partner_disconnected" }),
    );
    expect(state).toMatchObject({ screen: "ended", reason: "partner_disconnected" });
  });

  it("shows the end screen for a chat that ran out of time, with report and block available", () => {
    const state = run(
      ...chatting,
      server({ v, type: "chat.ended", matchId: MATCH, reason: "expired" }),
    );
    expect(state).toMatchObject({
      screen: "ended",
      reason: "expired",
      safety: { block: "available", report: "available" },
    });
  });

  it("carries a report sent in the chat over to the end screen; a block ends it as done", () => {
    const state = run(
      ...chatting,
      { type: "safety_sent", action: "report" },
      { type: "safety_sent", action: "block" },
      server({ v, type: "chat.ended", matchId: MATCH, reason: "blocked" }),
      server({ v, type: "chat.blocked", matchId: MATCH }),
    );
    expect(state).toMatchObject({
      screen: "ended",
      reason: "blocked",
      safety: { block: "done", report: "sending" },
    });
    expect(flowReducer(state, server({ v, type: "chat.reported", matchId: MATCH }))).toMatchObject({
      safety: { report: "done" },
    });
  });

  it("marks a rejected block or report as failed", () => {
    const state = run(...chatting, { type: "safety_sent", action: "report" });
    expect(
      flowReducer(
        state,
        server({ v, type: "error", code: "internal_error", fatal: false, rejected: "chat.report" }),
      ),
    ).toMatchObject({ safety: { report: "failed", block: "available" } });
  });

  it("turns a lost connection in a chat into connection_lost, and a fatal one into the error screen", () => {
    expect(
      run(...chatting, { type: "connection_end", end: { type: "lost" }, now: NOW }),
    ).toMatchObject({
      screen: "ended",
      reason: "connection_lost",
      requeue: "ready",
      safety: { block: "unavailable", report: "unavailable" },
    });
    expect(
      run(...chatting, {
        type: "connection_end",
        end: { type: "fatal", code: "session_expired" },
        now: NOW,
      }),
    ).toEqual({ screen: "error", kind: "session", retryAvailable: true, retryReadyAt: NOW });
  });

  it("drops block / report on the end screen when the connection is lost", () => {
    const ended = run(
      ...chatting,
      server({ v, type: "chat.ended", matchId: MATCH, reason: "left" }),
      { type: "requeue_ready" },
      { type: "requeue" },
    );
    expect(ended).toMatchObject({ requeue: "joining" });
    expect(
      flowReducer(ended, { type: "connection_end", end: { type: "lost" }, now: NOW }),
    ).toMatchObject({
      screen: "ended",
      reason: "left",
      requeue: "ready",
      safety: { block: "unavailable", report: "unavailable" },
    });
  });

  it("moves a requeue to the waiting screen, or to its error states", () => {
    const joining = run(
      ...chatting,
      server({ v, type: "chat.ended", matchId: MATCH, reason: "left" }),
      { type: "requeue_ready" },
      { type: "requeue" },
    );
    expect(flowReducer(joining, server({ v, type: "queue.waiting", expiresAt: NOW }))).toEqual({
      screen: "waiting",
      matching: { status: "waiting", cancelling: false, expiresAt: NOW },
    });
    expect(
      flowReducer(
        joining,
        server({
          v,
          type: "error",
          code: "queue_full",
          fatal: false,
          rejected: "queue.join",
          retryAfterMs: 10,
        }),
      ),
    ).toMatchObject({ screen: "waiting", matching: { status: "error", kind: "busy" } });
  });

  it("shows waiting-time errors on the waiting screen", () => {
    expect(
      run({ type: "search" }, { type: "connection_end", end: { type: "lost" }, now: NOW }),
    ).toEqual({ screen: "waiting", matching: { status: "error", kind: "connection" } });
    expect(
      run(
        { type: "search" },
        {
          type: "connection_end",
          end: { type: "fatal", code: "server_busy", retryAfterMs: 5 },
          now: NOW,
        },
      ),
    ).toEqual({
      screen: "waiting",
      matching: { status: "error", kind: "busy", retryAfterMs: 5 },
    });
  });

  it("waits before an error screen retry that came with retryAfterMs", () => {
    const state = run(...chatting, {
      type: "connection_end",
      end: { type: "fatal", code: "server_busy", retryAfterMs: 500 },
      now: NOW,
    });
    expect(state).toEqual({
      screen: "error",
      kind: "busy",
      retryAvailable: false,
      retryReadyAt: NOW + 500,
    });
    expect(flowReducer(state, { type: "retry_ready" })).toMatchObject({ retryAvailable: true });
  });

  it("home always returns to the landing page", () => {
    expect(run(...chatting, { type: "home" })).toEqual(initialFlowState);
  });
});
