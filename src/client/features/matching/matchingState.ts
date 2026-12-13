import { type FatalErrorCode, isFatalErrorCode } from "../../../shared/protocol";
import type { ErrorEvent, MatchId, ServerEvent } from "../../../shared/types";

/**
 * Why the waiting screen shows an error. Each kind maps to plain-language copy and to the actions
 * the user may take; internal codes, ids and details are never shown.
 *
 * - `busy`: `queue_full` / `server_busy`, too many people at once; retry later.
 * - `closed`: `closed`, outside the opening hours (HOURS-01); come back when it opens, no retry offered.
 * - `rate_limited`: `queue.join` too soon (requeue cooldown or rate limit); retry later.
 * - `session`: `session_invalid` / `session_expired`; the client must verify again.
 * - `replaced`: `session_replaced`; chatpop was opened in another tab (docs/protocol.md §7).
 * - `outdated`: `unsupported_version`; the app must be reloaded.
 * - `unavailable`: `service_unavailable`; emergency stop or maintenance, no retry offered.
 * - `connection`: the connection closed or failed without a fatal frame.
 * - `failed`: anything else that stopped the search: `policy_violation`, or `queue.join` rejected
 *   for a reason other than a duplicate join (`internal_error`, `invalid_event`, …). The socket may
 *   still be open, so the copy does not claim a disconnect.
 */
export type MatchingErrorKind =
  | "busy"
  | "closed"
  | "rate_limited"
  | "session"
  | "replaced"
  | "outdated"
  | "unavailable"
  | "connection"
  | "failed";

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
  | {
      status: "matched";
      matchId: MatchId;
      /**
       * The match crossed a `queue.cancel` the user had already sent (docs/protocol.md §5, ordering
       * and races): the server is MATCHED and the cancel was rejected. The owner of the connection
       * (I-18) decides whether to send `chat.leave` for this match.
       */
      cancelRequested: boolean;
    }
  | {
      status: "error";
      kind: MatchingErrorKind;
      /** Server-provided back-off for `busy` / `rate_limited`. Not displayed as a wait estimate. */
      retryAfterMs?: number | undefined;
    };

export type MatchingStatus = MatchingViewState["status"];

/**
 * What the user's "retry" action means, so the connection owner (I-18) knows what to do:
 * - `search`: send `queue.join` again (on the current connection, or after reconnecting if it closed),
 * - `verify`: verify again (Turnstile + session), then connect and join,
 * - `takeover`: reconnect from this tab after `session_replaced`; the newest connection wins (§7),
 * - `reload`: reload the app (`unsupported_version`).
 */
export type RetryIntent = "search" | "verify" | "takeover" | "reload";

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

const FATAL_ERROR_KIND: Record<FatalErrorCode, MatchingErrorKind> = {
  server_busy: "busy",
  session_invalid: "session",
  session_expired: "session",
  session_replaced: "replaced",
  unsupported_version: "outdated",
  service_unavailable: "unavailable",
  policy_violation: "failed",
};

/**
 * Pure state transition for the matchmaking screen (docs/protocol.md §4–§6).
 *
 * - `matched` is final for this screen (the chat screen takes over and handles later errors).
 * - In every other state a fatal error or connection loss shows the matching error: the socket is
 *   gone, so a later "search again" must not pretend to wait on it.
 * - Only `waiting` reacts to the other server events; `cancelled`, `expired` and `error` wait for
 *   `local.join`.
 * - Non-fatal errors only matter when they rejected a queue event. `invalid_state` on `queue.join`
 *   (sent twice) is ignored; on `queue.cancel` it is the race with `match.found` (§5), so the cancel
 *   is no longer pending and `match.found` normally follows.
 */
export function matchingReducer(
  state: MatchingViewState,
  action: MatchingAction,
): MatchingViewState {
  if (state.status === "matched") return state;

  if (action.type === "local.join") {
    return state.status === "waiting" ? state : { status: "waiting", cancelling: false };
  }
  if (action.type === "connection.lost") return { status: "error", kind: "connection" };
  if (action.type === "error" && isFatalErrorCode(action.code)) {
    return {
      status: "error",
      kind: FATAL_ERROR_KIND[action.code],
      retryAfterMs: action.retryAfterMs,
    };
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
      return { status: "matched", matchId: action.matchId, cancelRequested: state.cancelling };
    case "error":
      return nonFatalErrorTransition(state, action);
    default:
      return state;
  }
}

function nonFatalErrorTransition(
  state: Extract<MatchingViewState, { status: "waiting" }>,
  error: ErrorEvent,
): MatchingViewState {
  // A rejected cancel did not happen: usually `invalid_state` crossing `match.found`. Either way the
  // cancel is no longer pending, so the button must not stay stuck.
  if (error.rejected === "queue.cancel") return { ...state, cancelling: false };
  if (error.rejected !== "queue.join") return state;
  switch (error.code) {
    case "invalid_state":
      // `queue.join` sent twice; the first one is still in effect.
      return state;
    case "queue_full":
      return { status: "error", kind: "busy", retryAfterMs: error.retryAfterMs };
    case "closed":
      return { status: "error", kind: "closed", retryAfterMs: error.retryAfterMs };
    case "rate_limited":
      return { status: "error", kind: "rate_limited", retryAfterMs: error.retryAfterMs };
    default:
      // The server stayed IDLE (internal_error, invalid_event, frame_too_large, …).
      return { status: "error", kind: "failed" };
  }
}
