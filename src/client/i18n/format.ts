import type { KnownLocale } from "./locale";

/**
 * Locale-aware formatting for counts (I18N-01), so the online count (PRESENCE-02) reads naturally in every
 * display language without extra libraries.
 */

/** A whole number with the locale's grouping: 12,345 / 12,345 / 12,345 / 12,345. */
export function formatCount(value: number, locale: KnownLocale): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

/** The plural category of a count (`one`, `other` …) for copy that needs it, e.g. "1 person online". */
export function pluralCategory(value: number, locale: KnownLocale): Intl.LDMLPluralRule {
  return new Intl.PluralRules(locale).select(value);
}

/** Turnstile's language code for a display language (its widget text follows the page). */
export function turnstileLanguage(locale: KnownLocale): string {
  switch (locale) {
    case "zh-Hans":
      return "zh-cn";
    case "zh-Hant":
      return "zh-tw";
    default:
      return locale;
  }
}
