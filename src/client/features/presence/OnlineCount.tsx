import { useCopy, useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { ONLINE_COPY_I18N } from "./copy";

/**
 * `● 128人がオンライン` under the landing tagline (PRESENCE-02, docs/design-guidelines.md): a small pill
 * (thin border on `surface`) with a Brand dot in a soft halo (decorative, `aria-hidden`), the number in
 * bold tabular figures and the rest in `muted`. The line's height is always reserved, so nothing below
 * moves when the pill appears; there is no fade (a half-transparent line would fall below the contrast
 * minimum). It shows nothing at all while there is no count (never a made-up value; `0` only for a real
 * 0). Not a live region: refreshes are not announced.
 */
export function OnlineCount({ count, className }: { count: number | null; className?: string }) {
  const { locale } = useLocale();
  const copy = useCopy(ONLINE_COPY_I18N);
  return (
    <p lang={locale} className={cx(className, "m-0 flex min-h-8 items-center justify-center")}>
      {count !== null ? (
        <span className="inline-flex h-8 items-center gap-2 rounded-pill border border-border bg-surface px-3 text-[0.875rem] leading-none text-muted">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-brand ring-4 ring-brand/30"
          />
          <span>
            <strong className="font-bold text-text tabular-nums">
              {new Intl.NumberFormat(locale).format(count)}
            </strong>
            {copy.suffix}
          </span>
        </span>
      ) : null}
    </p>
  );
}
