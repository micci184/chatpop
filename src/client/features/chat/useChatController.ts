import { useCallback, useEffect, useReducer, useRef } from "react";
import { LIMITS } from "../../../config/limits";
import { PROTOCOL_VERSION } from "../../../shared/protocol/constants";
import { findTextProblem } from "../../../shared/schemas/common";
import type { ClientEvent, ClientMessageId, MatchId } from "../../../shared/types";
import {
  type ChatMessage,
  type ChatServerEvent,
  type ChatState,
  chatReducer,
  createChatState,
  type OwnChatMessage,
} from "./chatState";

export interface ChatControllerOptions {
  /** The current match. Mount one controller per match (e.g. `key={matchId}`). */
  matchId: MatchId;
  /** Sends one client event over the connection. The WebSocket transport arrives in I-18. */
  send: (event: ClientEvent) => void;
  /** Messages to start with (dev preview, tests). */
  initialMessages?: readonly ChatMessage[];
  /**
   * Correlation id factory for `chat.send`; defaults to `crypto.randomUUID()`, with a
   * `getRandomValues` fallback where it is missing (plain-http LAN dev URLs are not secure contexts).
   */
  createId?: () => ClientMessageId;
}

export interface ChatController {
  state: ChatState;
  /**
   * Feed a server event (`chat.message`, `chat.ack`, `chat.typing`, `chat.ended`, `error`).
   * `chat.ended` clears the partner's typing indicator and stops own typing reports.
   */
  receive: (event: ChatServerEvent) => void;
  /**
   * The connection dropped. Unacknowledged messages fail as `disconnected` without retry: losing
   * the connection ends the chat and the server never restores it (protocol §4). I-18 calls this
   * before moving to the end / error screen.
   */
  disconnected: () => void;
  /** Send a validated message. Text that breaks the shared rules is ignored. */
  sendMessage: (text: string) => void;
  /** Re-send a failed message whose `canRetry` is true, under its original `clientMsgId`. */
  retry: (key: string) => void;
  /** Report the local typing state; throttled to one `chat.typing` per `LIMITS.typingMinIntervalMs`. */
  setTyping: (typing: boolean) => void;
  /** End the chat (`chat.leave`). The end screen is I-16. */
  leave: () => void;
}

function defaultCreateId(): ClientMessageId {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Chat state machine for one match: applies server events, emits client events, owns the timers
 * (partner typing expiry, rate-limit retry, own typing throttle). Transport-agnostic.
 */
export function useChatController({
  matchId,
  send,
  initialMessages,
  createId = defaultCreateId,
}: ChatControllerOptions): ChatController {
  const [state, dispatch] = useReducer(chatReducer, undefined, () =>
    createChatState(matchId, initialMessages),
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const sendRef = useRef(send);
  sendRef.current = send;
  const createIdRef = useRef(createId);
  createIdRef.current = createId;

  // Partner typing expires LIMITS.typingTtlMs after the latest `typing: true`.
  useEffect(() => {
    if (!state.partnerTyping) return;
    const seq = state.partnerTypingSeq;
    const timer = setTimeout(() => dispatch({ type: "typing_expired", seq }), LIMITS.typingTtlMs);
    return () => clearTimeout(timer);
  }, [state.partnerTyping, state.partnerTypingSeq]);

  // Rate-limited messages become retryable after `retryAfterMs`.
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const m of state.messages) {
      if (m.author !== "own" || m.failure !== "rate_limited" || m.canRetry) continue;
      const key = m.key;
      // Clamp to setTimeout's 32-bit range.
      const delay = Math.min(Math.max(0, (m.retryAt ?? 0) - Date.now()), 2 ** 31 - 1);
      timers.push(setTimeout(() => dispatch({ type: "retry_ready", key }), delay));
    }
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [state.messages]);

  // Own typing: leading + trailing throttle, so the last state always goes out but never more
  // often than once per interval (the server silently drops anything faster).
  const typing = useRef({
    lastAt: Number.NEGATIVE_INFINITY,
    lastValue: false,
    pending: null as boolean | null,
    timer: null as ReturnType<typeof setTimeout> | null,
    /** The chat ended or the connection dropped: nothing more is reported. */
    stopped: false,
  });
  const stopTyping = useCallback(() => {
    const t = typing.current;
    t.stopped = true;
    t.pending = null;
    if (t.timer !== null) clearTimeout(t.timer);
    t.timer = null;
  }, []);
  const emitTyping = useCallback(
    (value: boolean) => {
      const t = typing.current;
      if (!value && !t.lastValue) return;
      t.lastAt = Date.now();
      t.lastValue = value;
      sendRef.current({ v: PROTOCOL_VERSION, type: "chat.typing", matchId, typing: value });
    },
    [matchId],
  );
  const setTyping = useCallback(
    (value: boolean) => {
      const t = typing.current;
      if (t.stopped) return;
      if (!value && !t.lastValue && t.pending === null) return;
      const wait = t.lastAt + LIMITS.typingMinIntervalMs - Date.now();
      if (wait <= 0 && t.timer === null) {
        emitTyping(value);
        return;
      }
      t.pending = value;
      if (t.timer !== null) return;
      t.timer = setTimeout(
        () => {
          t.timer = null;
          const next = t.pending;
          t.pending = null;
          if (next !== null) emitTyping(next);
        },
        Math.max(0, wait),
      );
    },
    [emitTyping],
  );
  useEffect(
    () => () => {
      if (typing.current.timer !== null) clearTimeout(typing.current.timer);
    },
    [],
  );

  const sendMessage = useCallback(
    (text: string) => {
      if (findTextProblem(text) !== null) return;
      const clientMsgId = createIdRef.current();
      dispatch({ type: "send", clientMsgId, text });
      sendRef.current({ v: PROTOCOL_VERSION, type: "chat.send", matchId, clientMsgId, text });
      // The partner's indicator clears when the message arrives; forget our own typing state
      // without sending `typing: false`.
      const t = typing.current;
      t.lastValue = false;
      t.pending = null;
    },
    [matchId],
  );

  const retry = useCallback(
    (key: string) => {
      const target = stateRef.current.messages.find(
        (m): m is OwnChatMessage => m.author === "own" && m.key === key,
      );
      if (target?.status !== "failed" || !target.canRetry) return;
      dispatch({ type: "retry", key });
      sendRef.current({
        v: PROTOCOL_VERSION,
        type: "chat.send",
        matchId,
        clientMsgId: target.clientMsgId,
        text: target.text,
      });
    },
    [matchId],
  );

  const receive = useCallback(
    (event: ChatServerEvent) => {
      // Typing after the end would only be answered with `stale_match`.
      if (event.type === "chat.ended" && event.matchId === matchId) stopTyping();
      dispatch({ type: "server", event, now: Date.now() });
    },
    [matchId, stopTyping],
  );
  const disconnected = useCallback(() => {
    stopTyping();
    dispatch({ type: "disconnected" });
  }, [stopTyping]);
  const leave = useCallback(
    () => sendRef.current({ v: PROTOCOL_VERSION, type: "chat.leave", matchId }),
    [matchId],
  );

  return { state, receive, disconnected, sendMessage, retry, setTyping, leave };
}
