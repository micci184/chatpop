import { LIMITS } from "../../../config/limits";
import { PROTOCOL_VERSION } from "../../../shared/protocol/constants";
import type {
  ClientEvent,
  ErrorEvent,
  MatchId,
  Reaction,
  ServerEvent,
  ServerEventOf,
} from "../../../shared/types";

/**
 * POP Reactions on the client (plan §4–§7), one store per match. Kept outside React state so that a
 * reaction re-renders only the bar and the overlay that subscribe to it, never the message list.
 *
 * - An own reaction is drawn only when the server accepts it (`chat.reacted`); a refused one never is.
 * - A partner's reaction is drawn once per `reactionId`; ids are remembered for this match only.
 * - At most `LIMITS.reactionMaxConcurrent` animations at once; extra ones are dropped, never queued.
 * - The buttons wait the full `reactionMinIntervalMs` and the `reactionRate` window by the local clock,
 *   and `retryAfterMs` after a `rate_limited`. A courtesy only: the server limit is the control.
 * - Received reactions can be hidden (`setShowReceived(false)`, #84): nothing is drawn or announced for
 *   them and the ones on screen go away; sending still works.
 * - Every received reaction that is shown bumps `received`, so the chat announcer can speak it.
 * - Nothing is stored, logged or re-sent; `stop` clears every animation and timer.
 */

export type ReactionServerEvent =
  | ServerEventOf<"chat.reacted">
  | ServerEventOf<"chat.reaction">
  | ServerEventOf<"chat.ended">
  | ErrorEvent;

/** Whether `event` belongs to POP Reactions only (`chat.ended` goes to the chat as well). */
export function isReactionEvent(
  event: ServerEvent,
): event is ServerEventOf<"chat.reacted"> | ServerEventOf<"chat.reaction"> | ErrorEvent {
  return (
    event.type === "chat.reacted" ||
    event.type === "chat.reaction" ||
    (event.type === "error" && event.rejected === "chat.react")
  );
}

export interface ActiveReaction {
  /** Local key, unique within the store. */
  key: number;
  reaction: Reaction;
  /** Horizontal lane, so animations at the same time do not sit on top of each other. */
  slot: number;
  /** Animation length in ms (shorter under Reduced Motion). */
  durationMs: number;
  /** Sent by this user (true) or received from the partner (false). */
  own: boolean;
}

/** The latest received reaction that was shown; `seq` grows with each one. */
export interface ReceivedReaction {
  readonly seq: number;
  readonly reaction: Reaction;
}

export interface ReactionSnapshot {
  readonly active: readonly ActiveReaction[];
  /** The buttons wait for the limit (local courtesy throttle or the server's `retryAfterMs`). */
  readonly waiting: boolean;
  /** Whether the partner's reactions are drawn and announced. */
  readonly showReceived: boolean;
  /** The latest received reaction that was shown, for the announcer; `null` before the first. */
  readonly received: ReceivedReaction | null;
}

export interface ReactionLimits {
  reactionMinIntervalMs: number;
  reactionRate: { count: number; windowMs: number };
  reactionMaxConcurrent: number;
  reactionAnimationMs: number;
}

export interface ReactionStoreOptions {
  matchId: MatchId;
  send: (event: ClientEvent) => void;
  /** Whether animations are reduced right now (`useReducedMotion`). */
  reducedMotion?: () => boolean;
  /** Whether received reactions start shown (the tab's choice; default true). */
  showReceived?: boolean;
  /** Called when the user changes it, so the next match of this tab starts the same way. */
  onShowReceivedChange?: (show: boolean) => void;
  /** Test seams. */
  now?: () => number;
  createId?: () => string;
  limits?: ReactionLimits;
}

export interface ReactionStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ReactionSnapshot;
  /** Send one reaction if the limit allows it now; returns whether it went out. */
  react: (reaction: Reaction) => boolean;
  receive: (event: ReactionServerEvent) => void;
  /** Show or hide the partner's reactions (the chat menu). */
  setShowReceived: (show: boolean) => void;
  /** An animation finished (`animationend`); its node goes away. */
  finish: (key: number) => void;
  /** Accept events again (after `stop`; React may mount an effect twice in development). */
  start: () => void;
  /** The chat ended or the screen unmounted: drop every animation and timer, send nothing more. */
  stop: () => void;
}

/** Ids remembered per match to draw each reaction once (plan §5). */
const SEEN_MAX = 32;
/** Reduced Motion: a short fade in place instead of rising (plan §4). */
export const REDUCED_MOTION_MS = 600;
/** Extra time before the fallback timer removes an animation whose `animationend` never came. */
const FALLBACK_SLACK_MS = 200;

/** Length of one animation: `pop` is snappier (1,300 of 1,500 ms), Reduced Motion a short fade. */
export function reactionDurationMs(
  reaction: Reaction,
  reduced: boolean,
  limits: ReactionLimits = LIMITS,
): number {
  if (reduced) return Math.min(REDUCED_MOTION_MS, limits.reactionAnimationMs);
  return reaction === "pop"
    ? Math.round((limits.reactionAnimationMs * 13) / 15)
    : limits.reactionAnimationMs;
}

/** Local time from which one more reaction may be sent; `-Infinity` if now. */
export function nextReactionAt(sent: readonly number[], limits: ReactionLimits = LIMITS): number {
  if (sent.length === 0) return Number.NEGATIVE_INFINITY;
  const last = sent[sent.length - 1] as number;
  const byInterval = last + limits.reactionMinIntervalMs;
  const { count, windowMs } = limits.reactionRate;
  const byCount =
    sent.length >= count
      ? (sent[sent.length - count] as number) + windowMs
      : Number.NEGATIVE_INFINITY;
  return Math.max(byInterval, byCount);
}

function defaultCreateId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function remember<T>(set: Set<T>, value: T): void {
  set.add(value);
  if (set.size > SEEN_MAX) set.delete(set.values().next().value as T);
}

export function createReactionStore({
  matchId,
  send,
  reducedMotion = () => false,
  now = Date.now,
  createId = defaultCreateId,
  limits = LIMITS,
  showReceived: initialShowReceived = true,
  onShowReceivedChange,
}: ReactionStoreOptions): ReactionStore {
  const listeners = new Set<() => void>();
  let snapshot: ReactionSnapshot = {
    active: [],
    waiting: false,
    showReceived: initialShowReceived,
    received: null,
  };
  let stopped = false;
  let nextKey = 1;
  /** Local times of the reactions sent, newest last (at most `reactionRate.count`). */
  let sent: number[] = [];
  /** Until when the server asked us to wait (`rate_limited`). */
  let serverWaitUntil = Number.NEGATIVE_INFINITY;
  /** Own reactions sent and not yet answered: `clientReactionId` → kind. */
  const pending = new Map<string, Reaction>();
  /** Partner reaction ids already drawn. */
  const seen = new Set<string>();
  const animationTimers = new Map<number, ReturnType<typeof setTimeout>>();
  let waitTimer: ReturnType<typeof setTimeout> | null = null;

  const emit = (next: ReactionSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const waitUntil = () => Math.max(nextReactionAt(sent, limits), serverWaitUntil);

  /** Recompute `waiting` and schedule the moment it ends. */
  const updateWaiting = () => {
    if (waitTimer !== null) clearTimeout(waitTimer);
    waitTimer = null;
    const until = waitUntil();
    const waiting = !stopped && until > now();
    if (waiting) {
      // Clamp to setTimeout's 32-bit range.
      const delay = Math.min(until - now(), 2 ** 31 - 1);
      waitTimer = setTimeout(updateWaiting, delay);
    }
    if (waiting !== snapshot.waiting) emit({ ...snapshot, waiting });
  };

  const show = (reaction: Reaction, own: boolean) => {
    if (stopped || snapshot.active.length >= limits.reactionMaxConcurrent) return;
    const used = new Set(snapshot.active.map((a) => a.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const durationMs = reactionDurationMs(reaction, reducedMotion(), limits);
    const key = nextKey++;
    animationTimers.set(
      key,
      setTimeout(() => finish(key), durationMs + FALLBACK_SLACK_MS),
    );
    emit({ ...snapshot, active: [...snapshot.active, { key, reaction, slot, durationMs, own }] });
  };

  const finish = (key: number) => {
    const timer = animationTimers.get(key);
    if (timer !== undefined) clearTimeout(timer);
    animationTimers.delete(key);
    if (!snapshot.active.some((a) => a.key === key)) return;
    emit({ ...snapshot, active: snapshot.active.filter((a) => a.key !== key) });
  };

  const react = (reaction: Reaction): boolean => {
    if (stopped || waitUntil() > now()) return false;
    const clientReactionId = createId();
    pending.set(clientReactionId, reaction);
    if (pending.size > SEEN_MAX) pending.delete(pending.keys().next().value as string);
    sent = [...sent, now()].slice(-limits.reactionRate.count);
    send({ v: PROTOCOL_VERSION, type: "chat.react", matchId, clientReactionId, reaction });
    updateWaiting();
    return true;
  };

  const receive = (event: ReactionServerEvent) => {
    if (stopped) return;
    switch (event.type) {
      case "chat.reacted": {
        if (event.matchId !== matchId) return;
        const kind = pending.get(event.clientReactionId);
        if (kind === undefined) return;
        pending.delete(event.clientReactionId);
        show(kind, true);
        return;
      }
      case "chat.reaction":
        if (event.matchId !== matchId || seen.has(event.reactionId)) return;
        remember(seen, event.reactionId);
        if (!snapshot.showReceived) return;
        // Announced even when the drawing cap drops the animation: the partner did react.
        emit({
          ...snapshot,
          received: { seq: (snapshot.received?.seq ?? 0) + 1, reaction: event.reaction },
        });
        show(event.reaction, false);
        return;
      case "chat.ended":
        if (event.matchId === matchId) stop();
        return;
      case "error":
        if (event.rejected !== "chat.react") return;
        if (event.clientReactionId !== undefined) pending.delete(event.clientReactionId);
        if (event.code === "rate_limited" && event.retryAfterMs !== undefined) {
          serverWaitUntil = Math.max(serverWaitUntil, now() + event.retryAfterMs);
          updateWaiting();
        }
        return;
    }
  };

  const stop = () => {
    stopped = true;
    for (const timer of animationTimers.values()) clearTimeout(timer);
    animationTimers.clear();
    if (waitTimer !== null) clearTimeout(waitTimer);
    waitTimer = null;
    pending.clear();
    if (snapshot.active.length > 0 || snapshot.waiting)
      emit({ ...snapshot, active: [], waiting: false });
  };

  const setShowReceived = (show: boolean) => {
    if (show === snapshot.showReceived) return;
    onShowReceivedChange?.(show);
    const active = show ? snapshot.active : snapshot.active.filter((a) => a.own);
    for (const a of snapshot.active) {
      if (active.includes(a)) continue;
      const timer = animationTimers.get(a.key);
      if (timer !== undefined) clearTimeout(timer);
      animationTimers.delete(a.key);
    }
    emit({ ...snapshot, showReceived: show, active });
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    react,
    receive,
    setShowReceived,
    finish,
    start() {
      if (!stopped) return;
      stopped = false;
      updateWaiting();
    },
    stop,
  };
}
