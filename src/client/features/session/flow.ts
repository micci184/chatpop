import { LIMITS } from "../../../config/limits";
import { PROTOCOL_VERSION } from "../../../shared/protocol";
import type { ErrorEvent, MatchId, ServerEvent } from "../../../shared/types";
import { type EndReason, initialSafetyStatus, type RequeueStatus } from "../ended/endedView";
import { type AppErrorKind, errorKindFor } from "../errors/errorView";
import {
  initialMatchingState,
  type MatchingViewState,
  matchingReducer,
} from "../matching/matchingState";
import type { SafetyAction, SafetyActionStatus } from "../safety/status";
import type { ConnectionEnd } from "./connection";

/** Block / report progress for the current (chat) or last (end screen) match. */
export interface SafetyState {
  block: SafetyActionStatus;
  report: SafetyActionStatus;
}

/**
 * The client state machine of plan §6 / docs/protocol.md §4, one variant per screen. It is built
 * only from server events, connection ends and the user's own intents; the server stays the source
 * of truth for matching. Message bodies are not part of it (they live in the chat screen's
 * controller and die with it).
 *
 * - `landing` = IDLE / VERIFYING (Turnstile and session creation run inside the landing page).
 * - `waiting` = WAITING, plus its outcomes (cancelled, expired, errors) and the short match-found
 *   transition before the chat screen takes over.
 * - `chat` = MATCHED.
 * - `ended` = ENDED. `matchId` is the last match, still the target of block / report while the
 *   connection lives.
 * - `error`: a fatal error during a chat or on the end screen (errors while waiting stay on the
 *   waiting screen, which has its own error states).
 */
export type FlowState =
  | { screen: "landing" }
  | { screen: "waiting"; matching: MatchingViewState }
  | { screen: "chat"; matchId: MatchId; safety: SafetyState }
  | {
      screen: "ended";
      matchId: MatchId;
      reason: EndReason;
      requeue: RequeueStatus;
      /** Local time from which "search again" is offered (`requeue` turns `ready`). */
      requeueReadyAt: number;
      safety: SafetyState;
    }
  | {
      screen: "error";
      kind: AppErrorKind;
      retryAvailable: boolean;
      /** Local time from which the retry is offered (`retryAvailable` turns true). */
      retryReadyAt: number;
    };

export type FlowAction =
  /** The user starts searching (after the landing page's human check, or "search again" when a
   *  new connection is needed). Shows the waiting screen. */
  | { type: "search" }
  /** A decoded server event, with the local time it arrived. */
  | { type: "server"; event: ServerEvent; now: number }
  /** The connection ended without the client closing it. */
  | { type: "connection_end"; end: ConnectionEnd; now: number }
  /** `queue.cancel` was sent. */
  | { type: "cancel" }
  /** The user cancelled before a socket could carry `queue.cancel`; the attempt was dropped. */
  | { type: "cancelled_locally" }
  /** The match-found transition finished; show the chat. */
  | { type: "match_shown"; matchId: MatchId }
  /** `queue.join` was sent from the end screen on the still-open connection. */
  | { type: "requeue" }
  /** The requeue cooldown passed. */
  | { type: "requeue_ready" }
  /** The wait before an error screen retry passed. */
  | { type: "retry_ready" }
  /** `chat.block` / `chat.report` was sent for the current or last match. */
  | { type: "safety_sent"; action: SafetyAction }
  /** Back to the landing page (client only; the connection is closed). */
  | { type: "home" };

export const initialFlowState: FlowState = { screen: "landing" };

const AVAILABLE: SafetyState = { block: "available", report: "available" };

function fatalEvent(end: Extract<ConnectionEnd, { type: "fatal" }>): ErrorEvent {
  const event: ErrorEvent = { v: PROTOCOL_VERSION, type: "error", code: end.code, fatal: true };
  if (end.retryAfterMs !== undefined) event.retryAfterMs = end.retryAfterMs;
  return event;
}

function errorScreen(end: Extract<ConnectionEnd, { type: "fatal" }>, now: number): FlowState {
  const retryReadyAt = now + (end.retryAfterMs ?? 0);
  return {
    screen: "error",
    kind: errorKindFor({ type: "protocol", code: end.code }),
    retryAvailable: retryReadyAt <= now,
    retryReadyAt,
  };
}

function ended(matchId: MatchId, reason: EndReason, safety: SafetyState, now: number): FlowState {
  if (reason === "connection_lost") {
    // A new connection has no last match, so nothing can be reported or blocked; the requeue
    // cooldown is the server's business on the next connection.
    return {
      screen: "ended",
      matchId,
      reason,
      requeue: "ready",
      requeueReadyAt: now,
      safety: initialSafetyStatus(reason),
    };
  }
  return {
    screen: "ended",
    matchId,
    reason,
    requeue: "cooldown",
    requeueReadyAt: now + LIMITS.requeueCooldownMs,
    // A report already sent in the chat carries over, so the same match is not reported twice.
    safety: reason === "blocked" ? { ...safety, block: "done" } : safety,
  };
}

/** Lost connection on the end screen: block / report need the server's `lastMatchId`, now gone. */
function withoutConnection(safety: SafetyState): SafetyState {
  const drop = (s: SafetyActionStatus): SafetyActionStatus => (s === "done" ? s : "unavailable");
  return { block: drop(safety.block), report: drop(safety.report) };
}

/** Applies `chat.blocked` / `chat.reported` / their rejections for `matchId`. */
function reduceSafety(safety: SafetyState, matchId: MatchId, event: ServerEvent): SafetyState {
  switch (event.type) {
    case "chat.blocked":
      return event.matchId === matchId ? { ...safety, block: "done" } : safety;
    case "chat.reported":
      return event.matchId === matchId ? { ...safety, report: "done" } : safety;
    case "error":
      if (event.rejected === "chat.block" && safety.block === "sending") {
        return { ...safety, block: "failed" };
      }
      if (event.rejected === "chat.report" && safety.report === "sending") {
        return { ...safety, report: "failed" };
      }
      return safety;
    default:
      return safety;
  }
}

function reduceServer(state: FlowState, event: ServerEvent, now: number): FlowState {
  switch (state.screen) {
    case "landing":
    case "error":
      return state;

    case "waiting": {
      const matching = state.matching;
      if (matching.status === "matched") {
        // The transition is still playing; the chat may already be over.
        if (event.type === "chat.ended" && event.matchId === matching.matchId) {
          return ended(matching.matchId, event.reason, AVAILABLE, now);
        }
        return state;
      }
      const next = matchingReducer(matching, event);
      if (next.status === "matched" && next.cancelRequested) {
        // The user's cancel crossed `match.found` (protocol §5). Their wish wins: the owner sends
        // `chat.leave` for this match, and the screen shows the cancel as done.
        return { screen: "waiting", matching: { status: "cancelled" } };
      }
      return next === matching ? state : { screen: "waiting", matching: next };
    }

    case "chat": {
      if (event.type === "chat.ended" && event.matchId === state.matchId) {
        return ended(state.matchId, event.reason, state.safety, now);
      }
      const safety = reduceSafety(state.safety, state.matchId, event);
      return safety === state.safety ? state : { ...state, safety };
    }

    case "ended": {
      if (state.requeue === "joining") {
        if (event.type === "queue.waiting" || event.type === "match.found") {
          return {
            screen: "waiting",
            matching: matchingReducer(initialMatchingState, event),
          };
        }
        if (event.type === "error" && event.rejected === "queue.join") {
          if (event.code === "rate_limited") {
            const requeueReadyAt = now + (event.retryAfterMs ?? LIMITS.requeueCooldownMs);
            return { ...state, requeue: "cooldown", requeueReadyAt };
          }
          // queue_full and anything else: the waiting screen explains it and offers a retry.
          return { screen: "waiting", matching: matchingReducer(initialMatchingState, event) };
        }
      }
      const safety = reduceSafety(state.safety, state.matchId, event);
      return safety === state.safety ? state : { ...state, safety };
    }
  }
}

function reduceEnd(state: FlowState, end: ConnectionEnd, now: number): FlowState {
  switch (state.screen) {
    case "landing":
    case "error":
      return state;
    case "waiting": {
      const matching = state.matching;
      if (matching.status === "matched") {
        return end.type === "lost"
          ? ended(matching.matchId, "connection_lost", AVAILABLE, now)
          : errorScreen(end, now);
      }
      return {
        screen: "waiting",
        matching: matchingReducer(
          matching,
          end.type === "lost" ? { type: "connection.lost" } : fatalEvent(end),
        ),
      };
    }
    case "chat":
      // Never pretend the chat goes on: it is over and the server will not restore it (§4).
      return end.type === "lost"
        ? ended(state.matchId, "connection_lost", state.safety, now)
        : errorScreen(end, now);
    case "ended":
      if (end.type === "fatal") return errorScreen(end, now);
      return {
        ...state,
        requeue: state.requeue === "joining" ? "ready" : state.requeue,
        safety: withoutConnection(state.safety),
      };
  }
}

/** Pure transition function of the client flow. */
export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case "search":
      return { screen: "waiting", matching: initialMatchingState };
    case "server":
      return reduceServer(state, action.event, action.now);
    case "connection_end":
      return reduceEnd(state, action.end, action.now);
    case "cancel":
      return state.screen === "waiting"
        ? { ...state, matching: matchingReducer(state.matching, { type: "local.cancel" }) }
        : state;
    case "cancelled_locally":
      return state.screen === "waiting" && state.matching.status === "waiting"
        ? { screen: "waiting", matching: { status: "cancelled" } }
        : state;
    case "match_shown":
      return state.screen === "waiting" &&
        state.matching.status === "matched" &&
        state.matching.matchId === action.matchId
        ? { screen: "chat", matchId: action.matchId, safety: AVAILABLE }
        : state;
    case "requeue":
      return state.screen === "ended" && state.requeue === "ready"
        ? { ...state, requeue: "joining" }
        : state;
    case "requeue_ready":
      return state.screen === "ended" && state.requeue === "cooldown"
        ? { ...state, requeue: "ready" }
        : state;
    case "retry_ready":
      return state.screen === "error" && !state.retryAvailable
        ? { ...state, retryAvailable: true }
        : state;
    case "safety_sent": {
      if (state.screen !== "chat" && state.screen !== "ended") return state;
      return { ...state, safety: { ...state.safety, [action.action]: "sending" } };
    }
    case "home":
      return initialFlowState;
  }
}
