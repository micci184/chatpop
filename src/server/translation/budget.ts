/**
 * The counting rules of the server translation path (TRANS-02, docs/translation-plan.md §7), as pure
 * functions so they are tested without a Durable Object. Only counts and times: never text, language or
 * anything about the person besides the internal session id, which never leaves the Worker.
 */

/** Name of the single `TranslationBudget` Durable Object instance. */
export const TRANSLATION_BUDGET_NAME = "global";

export type BudgetDecision = "ok" | "rate_limited" | "capacity_reached";

export interface BudgetLimits {
  readonly dailyCap: number;
  readonly perSessionPerMinute: number;
}

/** One session's fixed one-minute window. */
export interface SessionWindow {
  readonly start: number;
  readonly count: number;
}

/** The whole service's count for one UTC day. */
export interface DayCount {
  readonly day: string;
  readonly used: number;
}

const MINUTE = 60_000;

/** The UTC day of `now` (`YYYY-MM-DD`); the Workers AI allocation also resets at 00:00 UTC. */
export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Whether one more server translation may run now. Checks the session first (a refused session never uses the
 * day's budget), then the day. On `ok` the caller stores both new counts.
 */
export function decide(
  limits: BudgetLimits,
  day: DayCount,
  window: SessionWindow | undefined,
  now: number,
): { decision: BudgetDecision; day: DayCount; window: SessionWindow | undefined } {
  const today = day.day === utcDay(now) ? day : { day: utcDay(now), used: 0 };
  // A clock that goes backwards keeps the current window (fail closed).
  const current = window && now - window.start < MINUTE ? window : { start: now, count: 0 };
  if (current.count >= limits.perSessionPerMinute) {
    return { decision: "rate_limited", day: today, window: current };
  }
  if (today.used >= limits.dailyCap) {
    return { decision: "capacity_reached", day: today, window: current };
  }
  return {
    decision: "ok",
    day: { day: today.day, used: today.used + 1 },
    window: { start: current.start, count: current.count + 1 },
  };
}

/** Session windows that are over: dropped so the map stays small. */
export function expiredWindows(windows: ReadonlyMap<string, SessionWindow>, now: number): string[] {
  const expired: string[] = [];
  for (const [key, window] of windows) if (now - window.start >= MINUTE) expired.push(key);
  return expired;
}
