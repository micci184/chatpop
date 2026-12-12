import { z } from "zod";
import { LIMITS } from "../../config/limits";
import { TimestampSchema } from "../../shared/schemas/common";

/**
 * Per-session rate limits (I-20), as pure functions over a small immutable state.
 *
 * The Coordinator DO keeps one `SessionLimitState` per session: in the attachment of the session's live
 * connection (so it survives hibernation and is written before anything is sent, like the matching
 * fields), and in DO SQLite between connections (so a reload, a second tab or a reconnect does not reset
 * it; `LimitStore`). It holds only counters and timestamps: never message text, tokens, cookies or IPs.
 *
 * Every limit is keyed by the internal `sessionId`, never by connection or IP, and every function takes
 * the clock (`now`) so tests are deterministic. A clock that goes backwards never opens a window early
 * (fail closed).
 */

/** A fixed-window counter: `count` hits since `start`. */
const WindowCountSchema = z.strictObject({ start: TimestampSchema, count: z.int().positive() });

export type WindowCount = z.infer<typeof WindowCountSchema>;

/** One session's limit state; validated whenever it is read back from an attachment or storage. */
export const SessionLimitStateSchema = z.strictObject({
  /** Frames that reached the Coordinator (`LIMITS.frameRate`). */
  frames: WindowCountSchema.nullable(),
  /** Times of the relayed `chat.send`s inside the sliding window, oldest first (`LIMITS.messageRate`). */
  sends: z.array(TimestampSchema).max(LIMITS.messageRate.count),
  /** Non-fatal `error` replies (`LIMITS.errorReplyRate`). */
  errors: WindowCountSchema.nullable(),
  /** Protocol violations (`LIMITS.violationRate`). */
  violations: WindowCountSchema.nullable(),
  /**
   * Times of the stored `chat.report`s inside the sliding window, oldest first (`LIMITS.reportRate`, I-21).
   * Defaults to empty so limit state saved before I-21 still parses.
   */
  reports: z.array(TimestampSchema).max(LIMITS.reportRate.count).default([]),
  /**
   * Times of the relayed `chat.react`s inside the sliding window, oldest first (`LIMITS.reactionRate` and
   * `reactionMinIntervalMs`, all reaction kinds together). Times only: never which reaction it was.
   * Defaults to empty so limit state saved before POP Reactions still parses.
   */
  reactions: z.array(TimestampSchema).max(LIMITS.reactionRate.count).default([]),
  /** Accepted connections (`LIMITS.connectRate`). */
  connects: WindowCountSchema.nullable(),
  /** When the session last left the queue or a chat; starts the requeue cooldown. */
  lastQueueExitAt: TimestampSchema.nullable(),
});

export type SessionLimitState = z.infer<typeof SessionLimitStateSchema>;

export interface Rate {
  readonly count: number;
  readonly windowMs: number;
}

/** The limits this module enforces; `LIMITS` in production, shortened in tests. */
export interface RateLimitConfig {
  readonly messageRate: Rate;
  readonly frameRate: Rate;
  readonly errorReplyRate: Rate;
  readonly violationRate: Rate;
  readonly connectRate: Rate;
  readonly reportRate: Rate;
  readonly reactionRate: Rate;
  readonly reactionMinIntervalMs: number;
  readonly reactionIntervalToleranceMs: number;
  readonly requeueCooldownMs: number;
}

export const DEFAULT_RATE_LIMITS: RateLimitConfig = {
  messageRate: LIMITS.messageRate,
  frameRate: LIMITS.frameRate,
  errorReplyRate: LIMITS.errorReplyRate,
  violationRate: LIMITS.violationRate,
  connectRate: LIMITS.connectRate,
  reportRate: LIMITS.reportRate,
  reactionRate: LIMITS.reactionRate,
  reactionMinIntervalMs: LIMITS.reactionMinIntervalMs,
  reactionIntervalToleranceMs: LIMITS.reactionIntervalToleranceMs,
  requeueCooldownMs: LIMITS.requeueCooldownMs,
};

export function emptyLimitState(): SessionLimitState {
  return {
    frames: null,
    sends: [],
    reports: [],
    reactions: [],
    errors: null,
    violations: null,
    connects: null,
    lastQueueExitAt: null,
  };
}

/** Whether `window` is over at `now`. A clock that went backwards keeps it open (fail closed). */
function windowOver(window: WindowCount | null, now: number, rate: Rate): boolean {
  return window === null || now - window.start >= rate.windowMs;
}

/** Milliseconds until `window` is over (at least 1). */
function windowRemaining(window: WindowCount, now: number, rate: Rate): number {
  return Math.max(1, window.start + rate.windowMs - Math.max(now, window.start));
}

export interface Hit {
  readonly window: WindowCount;
  /** 0 if the hit is within the limit, else how long until the window is over. */
  readonly retryAfterMs: number;
  /** The hit is the first one over the limit in this window. */
  readonly firstOver: boolean;
}

/**
 * Count one hit in a fixed window. Hits over the limit are counted too (so the caller can tell the
 * first one apart), but never extend the window.
 */
export function hit(window: WindowCount | null, now: number, rate: Rate): Hit {
  if (window === null || windowOver(window, now, rate)) {
    return { window: { start: now, count: 1 }, retryAfterMs: 0, firstOver: rate.count < 1 };
  }
  const next = { start: window.start, count: window.count + 1 };
  if (next.count <= rate.count) return { window: next, retryAfterMs: 0, firstOver: false };
  return {
    window: next,
    retryAfterMs: windowRemaining(window, now, rate),
    firstOver: next.count === rate.count + 1,
  };
}

/** Admission of one frame (`LIMITS.frameRate`). */
export function admitFrame(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): { readonly state: SessionLimitState } & Hit {
  const result = hit(state.frames, now, config.frameRate);
  return { ...result, state: { ...state, frames: result.window } };
}

/** The relayed sends still inside the sliding window at `now` (future ones are kept: fail closed). */
function recentSends(state: SessionLimitState, now: number, rate: Rate): number[] {
  return state.sends.filter((at) => now - at < rate.windowMs);
}

/**
 * How long until one more `chat.send` is allowed (`LIMITS.messageRate`, sliding window); `0` if now.
 * Checking changes nothing: only relayed messages are recorded (`recordSend`).
 */
export function sendRetryAfterMs(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): number {
  const rate = config.messageRate;
  const recent = recentSends(state, now, rate);
  if (recent.length < rate.count) return 0;
  const oldest = recent[recent.length - rate.count] as number;
  return Math.max(1, oldest + rate.windowMs - Math.max(now, oldest));
}

/** Record a relayed `chat.send`; keeps at most `messageRate.count` times. */
export function recordSend(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): SessionLimitState {
  const rate = config.messageRate;
  const sends = [...recentSends(state, now, rate), now].slice(-rate.count);
  return { ...state, sends };
}

/** The times in `times` still inside a sliding window at `now` (future ones are kept: fail closed). */
function recent(times: readonly number[], now: number, rate: Rate): number[] {
  return times.filter((at) => now - at < rate.windowMs);
}

/** How long until a sliding window over `times` admits one more; `0` if now. */
function slidingRetryAfterMs(times: readonly number[], now: number, rate: Rate): number {
  const inWindow = recent(times, now, rate);
  if (inWindow.length < rate.count) return 0;
  const oldest = inWindow[inWindow.length - rate.count] as number;
  return Math.max(1, oldest + rate.windowMs - Math.max(now, oldest));
}

/**
 * How long until one more `chat.report` may be stored (`LIMITS.reportRate`, sliding window, I-21); `0` if
 * now. Checking changes nothing: only stored reports are recorded (`recordReport`), so a repeat for the
 * same match or a refused report costs nothing.
 */
export function reportRetryAfterMs(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): number {
  return slidingRetryAfterMs(state.reports, now, config.reportRate);
}

/** Record a stored `chat.report`; keeps at most `reportRate.count` times. */
export function recordReport(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): SessionLimitState {
  const rate = config.reportRate;
  return { ...state, reports: [...recent(state.reports, now, rate), now].slice(-rate.count) };
}

/**
 * How long until one more `chat.react` is allowed; `0` if now. Two rules, shared by every reaction kind
 * (so alternating kinds gains nothing): at most `reactionRate.count` per sliding `reactionRate.windowMs`,
 * and at least `reactionMinIntervalMs - reactionIntervalToleranceMs` after the previous accepted reaction
 * (the tolerance absorbs network jitter for a client that waits the full interval). Checking changes nothing: only
 * relayed reactions are recorded (`recordReaction`). A previous reaction in the future (clock went
 * backwards) keeps the interval closed until then (fail closed).
 */
export function reactionRetryAfterMs(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): number {
  const byCount = slidingRetryAfterMs(state.reactions, now, config.reactionRate);
  const interval = config.reactionMinIntervalMs - config.reactionIntervalToleranceMs;
  const last = state.reactions.length > 0 ? Math.max(...state.reactions) : null;
  const byInterval =
    last === null || now - last >= interval
      ? 0
      : Math.max(1, last + interval - Math.max(now, last));
  return Math.max(byCount, byInterval);
}

/** Record a relayed `chat.react`; keeps at most `reactionRate.count` times (no kind, no ids). */
export function recordReaction(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): SessionLimitState {
  const rate = config.reactionRate;
  return { ...state, reactions: [...recent(state.reactions, now, rate), now].slice(-rate.count) };
}

/** Admission of one non-fatal `error` reply (`LIMITS.errorReplyRate`): `send` false means drop it. */
export function admitErrorReply(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): { readonly state: SessionLimitState; readonly send: boolean } {
  const result = hit(state.errors, now, config.errorReplyRate);
  return { state: { ...state, errors: result.window }, send: result.retryAfterMs === 0 };
}

/** Record one protocol violation; `exceeded` means the connection must end (`policy_violation`). */
export function recordViolation(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): { readonly state: SessionLimitState; readonly exceeded: boolean } {
  const rate = config.violationRate;
  const result = hit(state.violations, now, rate);
  return {
    state: { ...state, violations: result.window },
    exceeded: result.window.count >= rate.count,
  };
}

/** Count one connection attempt (`LIMITS.connectRate`): `retryAfterMs` > 0 means reject it. */
export function admitConnect(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): { readonly state: SessionLimitState; readonly retryAfterMs: number } {
  const result = hit(state.connects, now, config.connectRate);
  return { state: { ...state, connects: result.window }, retryAfterMs: result.retryAfterMs };
}

/** The session left the queue or a chat at `now`: the requeue cooldown starts. */
export function recordQueueExit(state: SessionLimitState, now: number): SessionLimitState {
  return { ...state, lastQueueExitAt: now };
}

/** How long until the session may `queue.join` again (`LIMITS.requeueCooldownMs`); `0` if now. */
export function requeueRetryAfterMs(
  state: SessionLimitState,
  now: number,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): number {
  if (state.lastQueueExitAt === null) return 0;
  const until = state.lastQueueExitAt + config.requeueCooldownMs;
  if (now >= until) return 0;
  return Math.max(1, until - Math.max(now, state.lastQueueExitAt));
}

/**
 * From when on `state` limits nothing any more (every window and the cooldown are over), so it equals
 * `emptyLimitState()` and need not be kept; `null` if it is already empty. A window started in the
 * future (clock went backwards) counts from its start.
 */
export function limitStateIdleAt(
  state: SessionLimitState,
  config: RateLimitConfig = DEFAULT_RATE_LIMITS,
): number | null {
  const ends: number[] = [];
  const add = (window: WindowCount | null, rate: Rate) => {
    if (window !== null) ends.push(window.start + rate.windowMs);
  };
  add(state.frames, config.frameRate);
  add(state.errors, config.errorReplyRate);
  add(state.violations, config.violationRate);
  add(state.connects, config.connectRate);
  for (const at of state.sends) ends.push(at + config.messageRate.windowMs);
  for (const at of state.reports) ends.push(at + config.reportRate.windowMs);
  for (const at of state.reactions) {
    ends.push(at + Math.max(config.reactionRate.windowMs, config.reactionMinIntervalMs));
  }
  if (state.lastQueueExitAt !== null) ends.push(state.lastQueueExitAt + config.requeueCooldownMs);
  return ends.length === 0 ? null : Math.max(...ends);
}
