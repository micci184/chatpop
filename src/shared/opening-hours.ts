import type { OpeningHours } from "../config/opening-hours";

/**
 * Whether the service is open at a moment, from the daily window in `src/config/opening-hours.ts`
 * (HOURS-01). Pure arithmetic on epoch milliseconds and a fixed UTC offset, so the Worker and the SPA
 * agree and no time-zone database is needed. The server's answer is the one that counts: the client
 * only uses this to decide what the landing page shows.
 */
export type OpeningStatus =
  | {
      readonly open: true;
      /** When the current window ends (epoch ms), or `null` when the service is always open. */
      readonly closesAt: number | null;
    }
  | {
      readonly open: false;
      /** When the next window starts (epoch ms). */
      readonly opensAt: number;
    };

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

function minutesOfDay(time: string): number {
  const [hours = "0", minutes = "0"] = time.split(":");
  return Number(hours) * 60 + Number(minutes);
}

/** How long a window lasts, in milliseconds (`closes` earlier than `opens` runs past midnight). */
export function windowLengthMs(hours: NonNullable<OpeningHours>): number {
  const length = (minutesOfDay(hours.closes) - minutesOfDay(hours.opens)) * MINUTE_MS;
  return length > 0 ? length : length + DAY_MS;
}

export function openingStatus(hours: OpeningHours, now: number): OpeningStatus {
  if (hours === null) return { open: true, closesAt: null };
  const offset = hours.utcOffsetMinutes * MINUTE_MS;
  // Work on the configured clock: `local` is `now` shifted so that its UTC day is the local day.
  const local = now + offset;
  const dayStart = Math.floor(local / DAY_MS) * DAY_MS;
  // The most recent opening at or before `now`.
  let opened = dayStart + minutesOfDay(hours.opens) * MINUTE_MS;
  if (opened > local) opened -= DAY_MS;
  const closes = opened + windowLengthMs(hours);
  if (local < closes) return { open: true, closesAt: closes - offset };
  return { open: false, opensAt: opened + DAY_MS - offset };
}
