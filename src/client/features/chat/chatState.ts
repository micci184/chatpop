import type {
  ClientMessageId,
  ErrorEvent,
  MatchId,
  ProtocolErrorCode,
  ServerEventOf,
} from "../../../shared/types";

/**
 * Client-side view model of one chat (one match). Built only from the server's protocol events
 * plus local intents; the server stays the source of truth (an own message is "sent" only after
 * `chat.ack`). Message bodies live in memory only and are never logged or persisted.
 */

/**
 * Why an own message was not accepted:
 * - `rate_limited`: over `LIMITS.messageRate`; retry becomes possible after `retryAfterMs`
 * - `ended`: `stale_match`, the chat ended before the server saw the message; no retry
 * - `invalid`: `message_invalid`, the server rejected the text; no retry
 * - `error`: any other non-fatal error (e.g. `internal_error`); retry allowed
 * - `disconnected`: the connection dropped before `chat.ack`. Losing the connection ends the chat
 *   and the server never restores it (protocol §4), so there is nothing to retry against.
 */
export type SendFailure = "rate_limited" | "ended" | "invalid" | "error" | "disconnected";

/** `sent` means the server accepted and relayed the message (`chat.ack`), not that the partner read it. */
export type OwnMessageStatus = "sending" | "sent" | "failed";

export interface OwnChatMessage {
  author: "own";
  /** Stable local key (React key); survives retries. */
  key: string;
  /**
   * Correlation id of the `chat.send`; a retry reuses it. Retries only follow attempts the server
   * rejected (no `chat.ack`, nothing relayed) and never cross a reconnect, so the server needs no dedupe.
   */
  clientMsgId: ClientMessageId;
  text: string;
  status: OwnMessageStatus;
  /** Server time from `chat.ack`. */
  sentAt?: number;
  failure?: SendFailure;
  /** Whether the failed message may be sent again right now. */
  canRetry?: boolean;
  /** For `rate_limited`: local time (ms) from which a retry is allowed. */
  retryAt?: number;
}

export interface PartnerChatMessage {
  author: "partner";
  key: string;
  text: string;
  /** Server time from `chat.message`. */
  sentAt: number;
}

export type ChatMessage = OwnChatMessage | PartnerChatMessage;

export interface ChatState {
  matchId: MatchId;
  messages: readonly ChatMessage[];
  /** Partner typing indicator; expires `LIMITS.typingTtlMs` after the last `typing: true`. */
  partnerTyping: boolean;
  /** Increments on every `typing: true`, so an expiry timer can tell it is stale. */
  partnerTypingSeq: number;
  /** Counter for partner message keys. */
  nextPartnerKey: number;
}

export type ChatServerEvent =
  | ServerEventOf<"chat.message">
  | ServerEventOf<"chat.ack">
  | ServerEventOf<"chat.typing">
  | ServerEventOf<"chat.ended">
  | ErrorEvent;

export type ChatAction =
  /** A server event, with the local time it was received. */
  | { type: "server"; event: ChatServerEvent; now: number }
  /** The user sent a (validated, normalized) message; `chat.send` goes out with `clientMsgId`. */
  | { type: "send"; clientMsgId: ClientMessageId; text: string }
  /** Send a failed message again under the same correlation id; it moves to the end of the list. */
  | { type: "retry"; key: string }
  /** A rate-limited message may be retried now. */
  | { type: "retry_ready"; key: string }
  /** The partner typing indicator expired (only if `seq` is still the latest). */
  | { type: "typing_expired"; seq: number }
  /**
   * The connection dropped (I-18): every unacknowledged message fails as `disconnected`, without
   * retry, because the chat is over (protocol §4).
   */
  | { type: "disconnected" };

/**
 * Messages kept in memory per chat. Older ones are dropped from the top so long chats stay cheap
 * to render; nothing is persisted anyway.
 */
export const MAX_HISTORY = 500;

function append(messages: readonly ChatMessage[], message: ChatMessage): ChatMessage[] {
  const next = [...messages, message];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export function createChatState(
  matchId: MatchId,
  messages: readonly ChatMessage[] = [],
): ChatState {
  return { matchId, messages, partnerTyping: false, partnerTypingSeq: 0, nextPartnerKey: 0 };
}

function failureFor(code: ProtocolErrorCode): SendFailure {
  switch (code) {
    case "rate_limited":
      return "rate_limited";
    case "stale_match":
      return "ended";
    case "message_invalid":
      return "invalid";
    default:
      return "error";
  }
}

function updateOwn(
  state: ChatState,
  match: (m: OwnChatMessage) => boolean,
  update: (m: OwnChatMessage) => OwnChatMessage,
): ChatState {
  let changed = false;
  const messages = state.messages.map((m) => {
    if (m.author !== "own" || !match(m)) return m;
    changed = true;
    return update(m);
  });
  return changed ? { ...state, messages } : state;
}

/** Strip failure fields when a message leaves the `failed` state. */
function pending(m: OwnChatMessage): OwnChatMessage {
  return { author: "own", key: m.key, clientMsgId: m.clientMsgId, text: m.text, status: "sending" };
}

function reduceServer(state: ChatState, event: ChatServerEvent, now: number): ChatState {
  // Events for another (older) match are ignored: only the current match is shown.
  if (event.type !== "error" && event.matchId !== state.matchId) return state;

  switch (event.type) {
    case "chat.message":
      return {
        ...state,
        messages: append(state.messages, {
          author: "partner",
          key: `p${state.nextPartnerKey}`,
          text: event.text,
          sentAt: event.sentAt,
        }),
        // A message ends the partner's typing burst.
        partnerTyping: false,
        nextPartnerKey: state.nextPartnerKey + 1,
      };
    case "chat.ack":
      return updateOwn(
        state,
        (m) => m.clientMsgId === event.clientMsgId && m.status === "sending",
        (m) => ({ ...pending(m), status: "sent", sentAt: event.sentAt }),
      );
    case "chat.typing":
      return event.typing
        ? { ...state, partnerTyping: true, partnerTypingSeq: state.partnerTypingSeq + 1 }
        : { ...state, partnerTyping: false };
    case "chat.ended":
      // The end screen takes over (I-16 / I-18); until then nothing may look like the partner is typing.
      return state.partnerTyping ? { ...state, partnerTyping: false } : state;
    case "error": {
      if (event.clientMsgId === undefined) return state;
      const failure = failureFor(event.code);
      return updateOwn(
        state,
        (m) => m.clientMsgId === event.clientMsgId && m.status === "sending",
        (m) => {
          const failed: OwnChatMessage = {
            ...m,
            status: "failed",
            failure,
            canRetry: failure === "error",
          };
          if (failure === "rate_limited") failed.retryAt = now + (event.retryAfterMs ?? 0);
          return failed;
        },
      );
    }
  }
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "server":
      return reduceServer(state, action.event, action.now);
    case "send":
      return {
        ...state,
        messages: append(state.messages, {
          author: "own",
          key: action.clientMsgId,
          clientMsgId: action.clientMsgId,
          text: action.text,
          status: "sending",
        }),
      };
    case "retry": {
      const target = state.messages.find(
        (m): m is OwnChatMessage => m.author === "own" && m.key === action.key,
      );
      if (target?.status !== "failed" || !target.canRetry) return state;
      return {
        ...state,
        messages: [...state.messages.filter((m) => m !== target), pending(target)],
      };
    }
    case "retry_ready":
      return updateOwn(
        state,
        (m) => m.key === action.key && m.status === "failed" && m.failure === "rate_limited",
        (m) => ({ ...m, canRetry: true }),
      );
    case "typing_expired":
      return state.partnerTyping && action.seq === state.partnerTypingSeq
        ? { ...state, partnerTyping: false }
        : state;
    case "disconnected":
      return {
        ...updateOwn(
          state,
          (m) => m.status === "sending",
          (m) => ({ ...m, status: "failed", failure: "disconnected", canRetry: false }),
        ),
        partnerTyping: false,
      };
  }
}
