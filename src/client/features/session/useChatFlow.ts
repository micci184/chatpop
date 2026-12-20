import { useCallback, useEffect, useRef, useState } from "react";
import { LIMITS } from "../../../config/limits";
import { PROTOCOL_VERSION } from "../../../shared/protocol";
import type { Profile } from "../../../shared/schemas";
import type { ClientEvent, MatchId, ReportReason, ServerEvent } from "../../../shared/types";
import { useLocale } from "../../i18n/locale";
import type { ChatServerEvent } from "../chat/chatState";
import { FAREWELL_COPY } from "../chat/farewell";
import type { RetryIntent } from "../matching/matchingState";
import { matchAlerts } from "../notify/alerts";
import { syncPassport } from "../passport/backup";
import { addStamp, passportJoinFlags } from "../passport/store";
import type { ReactionServerEvent } from "../reactions/store";
import { readTranslationSettings } from "../translation/settings";
import { checkSession as defaultCheckSession, type SessionCheck } from "./checkSession";
import { type Connection, type ConnectionEnd, openConnection } from "./connection";
import { type FlowAction, type FlowState, flowReducer, initialFlowState } from "./flow";

export interface ChatFlowOptions {
  /** Test seam for the socket; defaults to `new WebSocket(url)`. */
  createSocket?: ((url: string) => WebSocket) | undefined;
  /** Test seam for the reconnect preflight (`GET /api/session`). */
  checkSession?: (() => Promise<SessionCheck>) | undefined;
  /** Test seam for `RetryIntent` `reload` (`unsupported_version`). */
  reload?: (() => void) | undefined;
}

/** Events for the chat screen: the conversation's and POP Reactions'. */
export type ChatScreenEvent = ChatServerEvent | ReactionServerEvent;

export type ChatEventListener = (event: ChatScreenEvent) => void;

export interface ChatFlow {
  state: FlowState;
  /** Landing: the human check passed and the session cookie is set. Connect and join. */
  /** Landing CTA passed the human check: join with the optional top-screen profile. */
  start: (profile?: Profile) => void;
  /** What the current (or last) partner chose to share in `match.found`; `{}` if nothing. */
  partner: Profile;
  /** Waiting: stop waiting. */
  cancel: () => void;
  /** Waiting / error screen: the user's retry, by intent. */
  retry: (intent: RetryIntent) => void;
  /** End screen: search again (never called automatically). */
  searchAgain: () => void;
  /**
   * Chat: "Next" (UI-08). Leaves the current chat (`chat.leave`, the partner sees the usual end
   * screen) and searches again at once: the waiting screen shows immediately and `queue.join` goes out
   * when the server's requeue cooldown has passed. The end screen is skipped; the draft is discarded.
   */
  next: () => void;
  /** Waiting / end / error screen: back to the landing page; the connection is closed. */
  home: () => void;
  /** Waiting: the match-found transition played. */
  matchShown: (matchId: MatchId) => void;
  /** Chat: send one chat event (`chat.send`, `chat.typing`, `chat.leave`) on the connection. */
  sendChat: (event: ClientEvent) => void;
  /**
   * Chat: receive the chat events of `matchId`. Events that arrived before the chat screen
   * mounted (during the match transition) are delivered first. Returns the unsubscribe function.
   */
  subscribeChat: (matchId: MatchId, listener: ChatEventListener) => () => void;
  /** Chat / end screen: block or report the current or last partner. */
  block: () => void;
  report: (reason: ReportReason) => void;
  /**
   * End screen: the partner's canned goodbye (FAREWELL-01) when it was their last message and arrived just before
   * `chat.ended{partner_left}`; it would otherwise vanish with the chat screen. Only one of the fixed goodbyes, in
   * any display language, is kept: anything typed is discarded with the conversation as before. Page memory only.
   */
  partingWords: string | null;
}

/** How soon before `partner_left` the partner's goodbye counts as their parting words. */
export const PARTING_WORDS_WINDOW_MS = 5_000;

/** The canned goodbyes of every display language: the only texts kept past the end of a chat. */
const FAREWELLS: ReadonlySet<string> = new Set(
  Object.values(FAREWELL_COPY).map((copy) => copy.farewell),
);

/** Chat events of one match, buffered until the chat screen subscribes. */
interface ChatChannel {
  matchId: MatchId;
  buffer: ChatScreenEvent[];
  listener: ChatEventListener | null;
}

/** Upper bound on buffered chat events (the transition lasts well under a second). */
const MAX_BUFFERED_CHAT_EVENTS = 100;

function chatEventOf(event: ServerEvent): ChatScreenEvent | null {
  switch (event.type) {
    case "chat.reacted":
    case "chat.reaction":
    case "chat.message":
    case "chat.ack":
    case "chat.typing":
    case "chat.ended":
      return event;
    case "error":
      return event.rejected === "chat.send" ||
        event.rejected === "chat.typing" ||
        event.rejected === "chat.react" ||
        event.rejected === "chat.leave"
        ? event
        : null;
    default:
      return null;
  }
}

/** The match block / report target: the current chat or the end screen's last match. */
function safetyTarget(state: FlowState): MatchId | null {
  if (state.screen === "chat") return state.matchId;
  if (state.screen === "ended" && state.reason !== "connection_lost") return state.matchId;
  return null;
}

/**
 * Owner of the WebSocket and of the client state machine (`flowReducer`): opens and closes the
 * connection, routes server events to the flow and to the chat screen, and turns the user's
 * intents into client events.
 *
 * Reconnect policy (docs/protocol.md §6–§7): nothing reconnects by itself. A lost or rejected
 * connection is shown as such; "search again" / "retry" first checks the session with
 * `GET /api/session`, then opens a new socket that starts in IDLE and joins the queue. An old chat
 * is never restored or shown as restored. Waits the server asked for (`retryAfterMs`, the requeue
 * cooldown) are honoured before the next `queue.join`.
 */
export function useChatFlow({
  createSocket,
  checkSession = defaultCheckSession,
  reload = () => window.location.reload(),
}: ChatFlowOptions = {}): ChatFlow {
  // The flow state lives in a ref so socket callbacks always see the latest state, even for
  // several frames in one task; React state mirrors it for rendering.
  const stateRef = useRef<FlowState>(initialFlowState);
  const [state, setState] = useState<FlowState>(initialFlowState);
  const apply = useCallback((action: FlowAction) => {
    const next = flowReducer(stateRef.current, action);
    if (next !== stateRef.current) {
      stateRef.current = next;
      setState(next);
    }
    return next;
  }, []);

  const options = useRef({ createSocket, checkSession, reload });
  options.current = { createSocket, checkSession, reload };

  const connection = useRef<Connection | null>(null);
  const channel = useRef<ChatChannel | null>(null);
  /** Bumped by every new search / cancel / home, so stale async steps stop. */
  const attempt = useRef(0);
  const delayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Local time before which `queue.join` would be rejected (cooldown or `retryAfterMs`). */
  const joinNotBefore = useRef(0);
  /** The profile from the top screen; kept in memory only, reused by "search again". */
  const profile = useRef<Profile>({});
  const [partner, setPartner] = useState<Profile>({});
  /** The current display language, sent as the matching hint (MATCH-01); read at each join. */
  const { locale } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  /**
   * `queue.join`, with the profile when one was given (and the translation consent when it is on), the display
   * language and the POP Passport flags
   * when either is on (read from the device at each join, PASS-02).
   */
  const joinEvent = useCallback((): ClientEvent => {
    // The sender's consent to translation (TRANS-02) travels with the profile, read at each join.
    const given: Profile = readTranslationSettings().allow
      ? { ...profile.current, allowTranslation: true }
      : profile.current;
    const passport = passportJoinFlags();
    return {
      v: PROTOCOL_VERSION,
      type: "queue.join",
      ...(Object.keys(given).length > 0 && { profile: given }),
      locale: localeRef.current,
      ...(passport && { passport }),
    };
  }, []);

  const clearDelay = useCallback(() => {
    if (delayTimer.current !== null) clearTimeout(delayTimer.current);
    delayTimer.current = null;
  }, []);

  const closeConnection = useCallback(() => {
    connection.current?.close();
    connection.current = null;
    channel.current = null;
  }, []);

  const send = useCallback((event: ClientEvent) => connection.current?.send(event) ?? false, []);
  const lastPartnerMessage = useRef<{ matchId: string; text: string; at: number } | null>(null);
  const [partingWords, setPartingWords] = useState<string | null>(null);

  const handleEvent = useCallback(
    (event: ServerEvent) => {
      const now = Date.now();
      const before = stateRef.current;

      if (event.type === "chat.message") {
        lastPartnerMessage.current = FAREWELLS.has(event.text)
          ? { matchId: event.matchId, text: event.text, at: now }
          : null;
      }
      if (event.type === "match.found") {
        lastPartnerMessage.current = null;
        setPartingWords(null);
      }
      if (event.type === "chat.ended") {
        const last = lastPartnerMessage.current;
        lastPartnerMessage.current = null;
        setPartingWords(
          event.reason === "partner_left" &&
            last?.matchId === event.matchId &&
            now - last.at <= PARTING_WORDS_WINDOW_MS
            ? last.text
            : null,
        );
      }

      if (event.type === "passport.stamp") {
        // Kept on the device; a duplicate country changes nothing. Nothing else reacts to it.
        // A new country is uploaded right away when the backup is on (PASS-03); never awaited.
        if (addStamp(event.stamp) !== null) void syncPassport();
        return;
      }
      if (event.type === "match.found") {
        channel.current = { matchId: event.matchId, buffer: [], listener: null };
        setPartner(event.partner);
        // A sound / notification for someone looking away (NOTIFY-01), once per match and only as set;
        // not for a match the user is cancelling.
        if (
          !(
            before.screen === "waiting" &&
            before.matching.status === "waiting" &&
            before.matching.cancelling
          )
        ) {
          matchAlerts().matchFound(event.matchId, localeRef.current);
        }
      }
      const chatEvent = chatEventOf(event);
      const target = channel.current;
      if (
        chatEvent &&
        target &&
        (chatEvent.type === "error" || chatEvent.matchId === target.matchId)
      ) {
        if (target.listener) target.listener(chatEvent);
        else if (target.buffer.length < MAX_BUFFERED_CHAT_EVENTS) target.buffer.push(chatEvent);
      }

      if (event.type === "queue.left" || event.type === "chat.ended") {
        joinNotBefore.current = Math.max(joinNotBefore.current, now + LIMITS.requeueCooldownMs);
      }
      if (event.type === "error" && event.retryAfterMs !== undefined) {
        joinNotBefore.current = Math.max(joinNotBefore.current, now + event.retryAfterMs);
      }

      apply({ type: "server", event, now });

      // The user's cancel crossed `match.found`: leave that match at once (the flow shows the
      // cancel as done and never opens the chat).
      if (
        event.type === "match.found" &&
        before.screen === "waiting" &&
        before.matching.status === "waiting" &&
        before.matching.cancelling
      ) {
        send({ v: PROTOCOL_VERSION, type: "chat.leave", matchId: event.matchId });
        channel.current = null;
      }
      if (event.type === "chat.ended" && channel.current?.matchId === event.matchId) {
        // The conversation is discarded with the chat screen; nothing is kept for the next match.
        channel.current = null;
      }
    },
    [apply, send],
  );

  const handleEnd = useCallback(
    (end: ConnectionEnd) => {
      const now = Date.now();
      connection.current = null;
      channel.current = null;
      if (end.type === "fatal" && end.retryAfterMs !== undefined) {
        joinNotBefore.current = Math.max(joinNotBefore.current, now + end.retryAfterMs);
      }
      apply({ type: "connection_end", end, now });
    },
    [apply],
  );

  /** Opens a new socket and joins the queue as soon as it is open. */
  const connect = useCallback(() => {
    closeConnection();
    const conn = openConnection({
      createSocket: options.current.createSocket,
      onOpen: () => conn.send(joinEvent()),
      onEvent: (event) => {
        if (connection.current === conn) handleEvent(event);
      },
      onEnd: (end) => {
        if (connection.current === conn) handleEnd(end);
      },
    });
    connection.current = conn;
  }, [closeConnection, handleEvent, handleEnd, joinEvent]);

  /**
   * Join the queue: on the open connection, or after a preflight on a new one. Waits first if the
   * server asked to (cooldown / `retryAfterMs`); the waiting screen is shown meanwhile.
   */
  const search = useCallback(() => {
    clearDelay();
    const current = ++attempt.current;
    apply({ type: "search" });
    const run = async () => {
      delayTimer.current = null;
      if (current !== attempt.current) return;
      // A later event may have pushed the cooldown out (e.g. `chat.ended` after "Next"): wait again.
      const remaining = joinNotBefore.current - Date.now();
      if (remaining > 0) {
        delayTimer.current = setTimeout(() => void run(), remaining);
        return;
      }
      if (connection.current?.isOpen) {
        send(joinEvent());
        return;
      }
      closeConnection();
      const check = await options.current.checkSession();
      if (current !== attempt.current) return;
      const now = Date.now();
      switch (check) {
        case "valid":
          connect();
          return;
        case "invalid":
          apply({ type: "connection_end", end: { type: "fatal", code: "session_invalid" }, now });
          return;
        case "unavailable":
          apply({
            type: "connection_end",
            end: { type: "fatal", code: "service_unavailable" },
            now,
          });
          return;
        case "failed":
          apply({ type: "connection_end", end: { type: "lost" }, now });
          return;
      }
    };
    const wait = joinNotBefore.current - Date.now();
    if (wait > 0) delayTimer.current = setTimeout(() => void run(), wait);
    else void run();
  }, [apply, clearDelay, closeConnection, connect, send, joinEvent]);

  const start = useCallback(
    (given: Profile = {}) => {
      profile.current = given;
      clearDelay();
      attempt.current += 1;
      // A fresh session: its requeue cooldown starts clean.
      joinNotBefore.current = 0;
      apply({ type: "search" });
      connect();
    },
    [apply, clearDelay, connect],
  );

  const cancel = useCallback(() => {
    const s = stateRef.current;
    if (s.screen !== "waiting" || s.matching.status !== "waiting") return;
    if (connection.current?.isOpen && delayTimer.current === null) {
      send({ v: PROTOCOL_VERSION, type: "queue.cancel" });
      apply({ type: "cancel" });
      return;
    }
    // Still waiting to join or connecting: drop the attempt; there is no queue entry to cancel
    // (an unopened socket is closed before it could join).
    clearDelay();
    attempt.current += 1;
    if (!connection.current?.isOpen) closeConnection();
    apply({ type: "cancelled_locally" });
  }, [apply, clearDelay, closeConnection, send]);

  const home = useCallback(() => {
    clearDelay();
    attempt.current += 1;
    closeConnection();
    apply({ type: "home" });
  }, [apply, clearDelay, closeConnection]);

  const retry = useCallback(
    (intent: RetryIntent) => {
      switch (intent) {
        case "search":
        case "takeover":
          // Takeover: the newest connection wins (protocol §7), so connecting again is enough.
          search();
          return;
        case "verify":
          // One path for every Turnstile / session-creation problem: the landing page's human check.
          home();
          return;
        case "reload":
          options.current.reload();
          return;
      }
    },
    [home, search],
  );

  const searchAgain = useCallback(() => {
    const s = stateRef.current;
    if (s.screen !== "ended" || s.requeue !== "ready") return;
    if (connection.current?.isOpen) {
      send(joinEvent());
      apply({ type: "requeue" });
      return;
    }
    search();
  }, [apply, search, send, joinEvent]);

  const next = useCallback(() => {
    const s = stateRef.current;
    if (s.screen !== "chat") return;
    send({ v: PROTOCOL_VERSION, type: "chat.leave", matchId: s.matchId });
    // The chat is over for this client: its late events are not delivered to anyone.
    channel.current = null;
    // The server starts the cooldown when it handles the leave; its `chat.ended` moves this later.
    joinNotBefore.current = Math.max(joinNotBefore.current, Date.now() + LIMITS.requeueCooldownMs);
    search();
  }, [search, send]);

  const matchShown = useCallback(
    (matchId: MatchId) => apply({ type: "match_shown", matchId }),
    [apply],
  );

  const sendChat = useCallback(
    (event: ClientEvent) => {
      send(event);
    },
    [send],
  );

  const subscribeChat = useCallback((matchId: MatchId, listener: ChatEventListener) => {
    const target = channel.current;
    if (!target || target.matchId !== matchId) return () => {};
    target.listener = listener;
    const buffered = target.buffer.splice(0);
    for (const event of buffered) listener(event);
    return () => {
      if (target.listener === listener) target.listener = null;
    };
  }, []);

  const block = useCallback(() => {
    const matchId = safetyTarget(stateRef.current);
    if (matchId === null) return;
    if (send({ v: PROTOCOL_VERSION, type: "chat.block", matchId })) {
      apply({ type: "safety_sent", action: "block" });
    }
  }, [apply, send]);

  const report = useCallback(
    (reason: ReportReason) => {
      const matchId = safetyTarget(stateRef.current);
      if (matchId === null) return;
      if (send({ v: PROTOCOL_VERSION, type: "chat.report", matchId, reason })) {
        apply({ type: "safety_sent", action: "report" });
      }
    },
    [apply, send],
  );

  // Timers derived from the state: the requeue cooldown and an error screen's wait.
  const readyAt =
    state.screen === "ended" && state.requeue === "cooldown"
      ? state.requeueReadyAt
      : state.screen === "error" && !state.retryAvailable
        ? state.retryReadyAt
        : null;
  useEffect(() => {
    if (readyAt === null) return;
    const action: FlowAction =
      stateRef.current.screen === "ended" ? { type: "requeue_ready" } : { type: "retry_ready" };
    const delay = Math.min(Math.max(0, readyAt - Date.now()), 2 ** 31 - 1);
    const timer = setTimeout(() => apply(action), delay);
    return () => clearTimeout(timer);
  }, [readyAt, apply]);

  // Leaving the app (unmount) closes the socket.
  useEffect(
    () => () => {
      clearDelay();
      attempt.current += 1;
      closeConnection();
    },
    [clearDelay, closeConnection],
  );

  return {
    state,
    start,
    partner,
    cancel,
    retry,
    searchAgain,
    next,
    home,
    matchShown,
    sendChat,
    subscribeChat,
    block,
    report,
    partingWords,
  };
}
