import type { OpeningHours } from "../../../config/opening-hours";
import { openingStatus, windowLengthMs } from "../../../shared/opening-hours";
import type { KnownLocale } from "../../i18n/locale";

/**
 * Formatting for the opening hours (HOURS-01). Clock times are shown in the visitor's own time zone
 * (the window is configured in a fixed offset, but a visitor elsewhere needs their local time), in the
 * display language's usual form.
 */

const MINUTE_MS = 60_000;

/** A moment as a local clock time: `21:00` / `9:00 PM`. */
export function formatClock(at: number, locale: KnownLocale): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(at);
}

/**
 * A remaining time as whole hours and minutes, rounded up so it never reads as nothing while still
 * closed: `{ hours: 3, minutes: 12 }`, `{ hours: 0, minutes: 45 }`. The wording is the copy's.
 */
export function remainingParts(ms: number): { readonly hours: number; readonly minutes: number } {
  const total = Math.max(1, Math.ceil(ms / MINUTE_MS));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** The start and end of the current window, or of the next one while closed. `null` when always open. */
export function currentWindow(
  hours: OpeningHours,
  now: number,
): { readonly opensAt: number; readonly closesAt: number } | null {
  if (hours === null) return null;
  const status = openingStatus(hours, now);
  const length = windowLengthMs(hours);
  if (!status.open) return { opensAt: status.opensAt, closesAt: status.opensAt + length };
  // `closesAt` is only `null` for "always open", handled above.
  const closesAt = status.closesAt ?? now;
  return { opensAt: closesAt - length, closesAt };
}
