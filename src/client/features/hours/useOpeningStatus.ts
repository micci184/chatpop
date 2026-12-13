import { useEffect, useState } from "react";
import { OPENING_HOURS, type OpeningHours } from "../../../config/opening-hours";
import { type OpeningStatus, openingStatus } from "../../../shared/opening-hours";

const MINUTE_MS = 60_000;

/**
 * The opening status by this device's clock, and the moment it was read (HOURS-01). Re-read at every
 * full minute (so a countdown in minutes stays right) and exactly when the window opens or closes. The
 * server decides whether a search is accepted; this only chooses what the landing page shows.
 */
export function useOpeningStatus(hours: OpeningHours = OPENING_HOURS): {
  readonly status: OpeningStatus;
  readonly now: number;
} {
  const [now, setNow] = useState(() => Date.now());
  const status = openingStatus(hours, now);
  const change = status.open ? status.closesAt : status.opensAt;

  useEffect(() => {
    if (hours === null) return;
    const untilMinute = MINUTE_MS - (now % MINUTE_MS);
    const untilChange = change === null ? untilMinute : Math.max(0, change - now);
    // A little late rather than early, so the status has really changed when it is read again.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(untilMinute, untilChange) + 50);
    return () => clearTimeout(timer);
  }, [hours, now, change]);

  return { status, now };
}
