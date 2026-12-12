import type { KnownLocale } from "./locale";

/**
 * Locale-aware formatting for counts and times (I18N-01), so the online count (PRESENCE-02) and the
 * chat timer (TIMER-03) read naturally in every display language without extra libraries.
 */

/** A whole number with the locale's grouping: 12,345 / 12,345 / 12,345 / 12,345. */
export function formatCount(value: number, locale: KnownLocale): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

/** The plural category of a count (`one`, `other` …) for copy that needs it, e.g. "1 person online". */
export function pluralCategory(value: number, locale: KnownLocale): Intl.LDMLPluralRule {
  return new Intl.PluralRules(locale).select(value);
}

/**
 * Remaining time as `m:ss` (`4:32`, `0:05`, `12:00`), rounded up to whole seconds so it never shows
 * `0:00` while time is left. Negative or non-finite values show `0:00`. Digits are ASCII in every
 * locale, so the width stays fixed with tabular figures.
 */
export function formatClock(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 0;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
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
