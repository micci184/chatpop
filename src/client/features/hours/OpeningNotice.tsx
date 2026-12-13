import { OPENING_HOURS, type OpeningHours } from "../../../config/opening-hours";
import type { OpeningStatus } from "../../../shared/opening-hours";
import { useCopy, useLocale } from "../../i18n/locale";
import { HOURS_COPY_I18N } from "./copy";
import { currentWindow, formatClock, remainingParts } from "./format";

/**
 * What the landing page says about the opening hours (HOURS-01, docs/design-guidelines.md).
 *
 * - Closed: a panel in place of the start button — when the service opens, how long until then, and the
 *   daily window. Thin border on `surface`, no icon, no animation.
 * - Open inside a window: one quiet line with the closing time.
 * - Always open: nothing.
 *
 * Not a live region: the countdown changes every minute and must not be announced each time.
 */
export function OpeningNotice({
  status,
  now,
  hours = OPENING_HOURS,
}: {
  status: OpeningStatus;
  now: number;
  hours?: OpeningHours;
}) {
  const { locale } = useLocale();
  const copy = useCopy(HOURS_COPY_I18N);
  const window = currentWindow(hours, now);
  if (window === null) return null;

  if (status.open) {
    return (
      <p lang={locale} className="m-0 text-center text-body text-muted">
        {copy.openUntil(formatClock(window.closesAt, locale))}
      </p>
    );
  }
  const remaining = remainingParts(status.opensAt - now);
  return (
    <div
      lang={locale}
      data-opening="closed"
      className="flex w-full flex-col items-center gap-1 rounded-[0.5rem] border border-border bg-surface px-4 py-5 text-center"
    >
      <p className="m-0 text-title font-bold text-balance text-text [word-break:auto-phrase]">
        {copy.opensAt(formatClock(status.opensAt, locale))}
      </p>
      <p className="m-0 text-lead text-text tabular-nums">
        {copy.opensIn(copy.duration(remaining.hours, remaining.minutes))}
      </p>
      <p className="m-0 mt-2 text-body text-muted">
        {copy.daily(formatClock(window.opensAt, locale), formatClock(window.closesAt, locale))}
      </p>
    </div>
  );
}
