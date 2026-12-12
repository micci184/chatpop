const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A duration in Japanese for the policy texts, exact rather than rounded, so a limit that is not a whole
 * number of hours or days is never misstated: `24時間`, `1時間30分`, `30日`. Whole days are used from two
 * days up; anything else is written in hours, minutes and seconds.
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) throw new RangeError(`invalid duration: ${ms}`);
  if (ms >= 2 * DAY && ms % DAY === 0) return `${ms / DAY}日`;
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const seconds = Math.ceil((ms % MINUTE) / SECOND);
  const parts = [
    hours > 0 ? `${hours}時間` : "",
    minutes > 0 ? `${minutes}分` : "",
    seconds > 0 ? `${seconds}秒` : "",
  ].join("");
  return parts || "0秒";
}
