import { isCountryCode } from "../../../shared/geo";
import type { Region } from "../../../shared/schemas";
import type { Locale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { regionLabel } from "./labels";

/**
 * Flag images (UI-08) from the pinned `flag-icons` package (MIT, docs/licenses.md), built as files
 * of this site: the CSP allows images from `'self'` only, so they are never inlined as `data:` URLs
 * (see `assetsInlineLimit` in vite.config.ts) and nothing is loaded from another host. Only the URL
 * map is in the bundle; a browser fetches the one flag it shows.
 */
const FLAG_URLS = import.meta.glob<string>("/node_modules/flag-icons/flags/4x3/??.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

/** The flag URL of a current ISO 3166-1 code; `undefined` for `other` or an unknown value. */
export function flagUrl(region: Region | string | undefined): string | undefined {
  if (!region || !isCountryCode(region)) return undefined;
  return FLAG_URLS[`/node_modules/flag-icons/flags/4x3/${region.toLowerCase()}.svg`];
}

export interface FlagProps {
  /** The code the partner chose. Only the fixed ISO list maps to an image; never free text or a URL. */
  region: Region | undefined;
  locale: Locale;
  className?: string | undefined;
  /**
   * Beside text that already names the country (an option of the country field, UI-09): `alt=""`, and
   * loaded only when scrolled into view, so an open list of 250 countries fetches the visible flags only.
   */
  decorative?: boolean | undefined;
}

/**
 * A country's flag, named by the country in the viewer's language so screen readers read the
 * country, not "flag" or two letters. Nothing for `other`, an unset region or a code without a flag.
 */
export function Flag({ region, locale, className, decorative }: FlagProps) {
  const src = flagUrl(region);
  if (!src || !region) return null;
  return (
    <img
      src={src}
      alt={decorative ? "" : regionLabel(region, locale)}
      loading={decorative ? "lazy" : undefined}
      width={20}
      height={15}
      draggable={false}
      className={cx(
        "inline-block h-[0.9em] w-auto shrink-0 rounded-[2px] ring-1 ring-border",
        className,
      )}
    />
  );
}
