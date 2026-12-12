/**
 * Per-session report limit (I-21), as a pure function so it can be tested with an injected clock.
 *
 * The Coordinator counts a session's reports from the report store itself (`created_at` of the rows the
 * session filed), so the limit is keyed by `sessionId`, survives reconnects, new tabs and hibernation,
 * and needs no counter of its own.
 */

export interface ReportRate {
  /** Most reports per window. */
  readonly count: number;
  readonly windowMs: number;
}

/**
 * Milliseconds until the session may file another report, or `0` if it may now. `filedAt` holds the
 * `created_at` of the session's reports (any order; entries outside the window are ignored). A report
 * is allowed while fewer than `rate.count` fall within `(now - windowMs, now]`; otherwise the answer is
 * when enough of them have left the window, at least 1 ms.
 */
export function reportRetryAfterMs(
  filedAt: readonly number[],
  now: number,
  rate: ReportRate,
): number {
  const inWindow = filedAt.filter((t) => t > now - rate.windowMs).sort((x, y) => x - y);
  if (inWindow.length < rate.count) return 0;
  // Once this entry leaves the window, `count - 1` remain and one more report fits.
  const freeing = inWindow[inWindow.length - rate.count] as number;
  return Math.max(1, freeing + rate.windowMs - now);
}
