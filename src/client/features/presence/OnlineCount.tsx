import { useCopy, useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { ONLINE_COPY_I18N } from "./copy";

/**
 * `● 128人がオンライン` under the landing tagline (PRESENCE-02, docs/design-guidelines.md). The line's
 * height is always reserved, so nothing below moves when it appears (no fade: a half-transparent
 * line would fall below the contrast minimum while it runs). It shows nothing at all while there is no count (never a made-up value; `0` only for a real 0). Not a
 * live region: refreshes are not announced.
 */
export function OnlineCount({ count, className }: { count: number | null; className?: string }) {
  const { locale } = useLocale();
  const copy = useCopy(ONLINE_COPY_I18N);
  const shown = count !== null;
  return (
    <p
      lang={locale}
      className={cx(
        className,
        "m-0 flex min-h-6 flex-wrap items-center justify-center gap-x-2 text-body text-muted",
      )}
    >
      {shown ? (
        <span className="inline-flex flex-wrap items-center justify-center gap-x-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-text">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-brand" />
            {copy.online(new Intl.NumberFormat(locale).format(count))}
          </span>{" "}
          {/* The space keeps the number and the note apart when read as text (flex hides it visually). */}
          <span>{copy.note}</span>
        </span>
      ) : null}
    </p>
  );
}
