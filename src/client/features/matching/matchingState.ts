import type { MatchId, ProtocolErrorCode, ServerEvent } from "../../../shared/types";

/**
 * Why the waiting screen shows an error. Each kind maps to plain-language copy and to the actions
 * the user may take; internal codes, ids and details are never shown.
 *
 * - `busy`: `queue_full` / `server_busy`, too many people at once; retry later.
 * - `rate_limited`: `queue.join` too soon (requeue cooldown or rate limit); retry later.
 * - `session`: `session_invalid` / `session_expired`; the client must verify again.
 * - `replaced`: `session_replaced`; chatpop was opened in another tab.
 * - `outdated`: `unsupported_version`; the app must be reloaded.
 * - `unavailable`: `service_unavailable`; emergency stop or maintenance, no retry offered.
 * - `connection`: the connection closed or failed (close without a fatal frame, `policy_violation`,
 *   or a non-fatal `internal_error` on `queue.join`).
 */
export type MatchingErrorKind =
  | "busy"
  | "rate_limited"
  | "session"
  | "replaced"
  | "outdated"
  | "unavailable"
  | "connection";

/**
 * What the waiting screen shows. Derived only from server events (plus the user's own
 * join/cancel requests); the client never decides on its own that a match exists.
 * No user counts or wait-time estimates are part of the state, on purpose.
 */
export type MatchingViewState =
  | {
      status: "waiting";
      /** Server time when the queue entry expires (`queue.waiting`); unknown until confirmed. Not displayed. */
      expiresAt?: number;
      /** `queue.cancel` was sent and `queue.left` has not arrived yet. */
      cancelling: boolean;
    }
  | { status: "cancelled" }
  | { status: "expired" }
  | { status: "matched"; matchId: MatchId }
  | {
      status: "error";
      kind: MatchingErrorKind;
      /** Server-provided back-off for `busy` / `rate_limited`. Not displayed as a wait estimate. */
      retryAfterMs?: number | undefined;
    };

export type MatchingStatus = MatchingViewState["status"];

/**
 * Inputs to the reducer: decoded server events, the user's own requests, and connection loss.
 * `local.join` is dispatched when the client sends `queue.join`, `local.cancel` when it sends `queue.cancel`.
 */
export type MatchingAction =
  | ServerEvent
  | { type: "local.join" }
  | { type: "local.cancel" }
  | { type: "connection.lost" };

/** The state right after the client sent `queue.join`. */
export const initialMatchingState: MatchingViewState = { status: "waiting", cancelling: false };

const FATAL_ERROR_KIND: Partial<Record<ProtocolErrorCode, MatchingErrorKind>> = {
  server_busy: "busy",
  session_invalid: "session",
  session_expired: "session",
  session_replaced: "replaced",
  unsupported_version: "outdated",
  service_unavailable: "unavailable",
  policy_violation: "connection",
};

/**
 * Pure state transition for the matchmaking screen (docs/protocol.md §4–§6).
 *
 * - Only `WAITING` reacts to server events; `cancelled`, `expired` and `error` wait for `local.join`,
 *   and `matched` is final for this screen (the chat screen takes over).
 * - A fatal error or connection loss always ends the wait, whatever event it rejected.
 * - Non-fatal errors only matter when they rejected `queue.join`. `invalid_state` on `queue.cancel`
 *   is the expected race with `match.found` (§5) and is ignored; `match.found` follows.
 */
export function matchingReducer(
  state: MatchingViewState,
  action: MatchingAction,
): MatchingViewState {
  if (action.type === "local.join") {
    return state.status === "waiting" || state.status === "matched"
      ? state
      : { status: "waiting", cancelling: false };
  }
  if (state.status !== "waiting") return state;

  switch (action.type) {
    case "local.cancel":
      return state.cancelling ? state : { ...state, cancelling: true };
    case "queue.waiting":
      return { ...state, expiresAt: action.expiresAt };
    case "queue.left":
      return { status: action.reason };
    case "match.found":
      return { status: "matched", matchId: action.matchId };
    case "connection.lost":
      return { status: "error", kind: "connection" };
    case "error":
      return errorTransition(state, action);
    default:
      return state;
  }
}

function errorTransition(
  state: MatchingViewState,
  error: Extract<ServerEvent, { type: "error" }>,
): MatchingViewState {
  if (error.fatal) {
    return {
      status: "error",
      kind: FATAL_ERROR_KIND[error.code] ?? "connection",
      retryAfterMs: error.retryAfterMs,
    };
  }
  if (error.rejected !== "queue.join") return state;
  switch (error.code) {
    case "queue_full":
      return { status: "error", kind: "busy", retryAfterMs: error.retryAfterMs };
    case "rate_limited":
      return { status: "error", kind: "rate_limited", retryAfterMs: error.retryAfterMs };
    case "internal_error":
      return { status: "error", kind: "connection" };
    default:
      // `invalid_state`: `queue.join` sent twice; the first one is still in effect.
      return state;
  }
}
