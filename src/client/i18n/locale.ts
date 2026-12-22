import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { BROWSER_STORAGE } from "../lib/browserStorage";

/**
 * Display languages (docs/feature-expansion-plan.md §5, I18N-01).
 *
 * - `KNOWN_LOCALES`: every language the app is being built for, in switch order. Browser-language
 *   detection resolves to one of these, and the server accepts each as a matching hint (`MATCH_LOCALES`).
 * - `LOCALES`: the ones that ship today, i.e. whose copy is complete. Adding a known locale here is the
 *   one switch that turns it on: `Localized<T>` then makes every copy without it a type error, and the
 *   copy test checks that none is empty.
 *
 * Japanese is the default and the language of the legal texts. The choice is a UI preference, kept in
 * `localStorage` under one key and nothing else: no profile or chat data is stored.
 */
export const KNOWN_LOCALES = ["ja", "en", "ko", "zh-Hans", "zh-Hant", "es", "fr", "th"] as const;
export type KnownLocale = (typeof KNOWN_LOCALES)[number];

export const LOCALES = [
  "ja",
  "en",
  "ko",
  "zh-Hans",
  "zh-Hant",
  "es",
  "fr",
  "th",
] as const satisfies readonly KnownLocale[];
export type Locale = (typeof LOCALES)[number];

/** Used when neither a stored choice nor a browser language picks a shipped locale (§16: operator). */
export const DEFAULT_LOCALE: Locale = "ja";

/** A value in every display language. */
export type Localized<T> = Readonly<Record<Locale, T>>;

export const LOCALE_STORAGE_KEY = BROWSER_STORAGE.locale.key;

/** Each language's name in itself, for the switch (no flags). */
export const LOCALE_NAMES: Readonly<Record<KnownLocale, string>> = {
  ja: "日本語",
  en: "English",
  ko: "한국어",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  es: "Español",
  fr: "Français",
  th: "ไทย",
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Languages with one display locale for every region and script. */
const SINGLE_LOCALE_LANGUAGES = new Set(["ja", "en", "ko", "es", "fr", "th"]);

/** Chinese regions that write Traditional characters; others (and a bare `zh`) get Simplified. */
const TRADITIONAL_REGIONS = new Set(["TW", "HK", "MO"]);

/**
 * The known locale a BCP 47 tag asks for, or `null`: `ja*` → `ja`, `en*` → `en`, `ko*` → `ko`,
 * `es*` → `es`, `fr*` → `fr`, `th*` → `th`;
 * Chinese by its script subtag first (`zh-Hant*`, `zh-Hans*`), else by region (TW / HK / MO →
 * Traditional), else Simplified. Matching ignores case. Anything else, or a malformed tag, is `null`.
 */
export function knownLocaleOf(tag: string): KnownLocale | null {
  const parts = tag.trim().replace(/_/g, "-").split("-");
  const language = parts[0]?.toLowerCase();
  if (!language || !/^[a-z]{2,3}$/.test(language)) return null;
  if (SINGLE_LOCALE_LANGUAGES.has(language)) return language as KnownLocale;
  if (language !== "zh") return null;
  const rest = parts.slice(1);
  const script = rest.find((part) => /^[a-z]{4}$/i.test(part))?.toLowerCase();
  if (script === "hant") return "zh-Hant";
  if (script === "hans") return "zh-Hans";
  const region = rest.find((part) => /^([a-z]{2}|\d{3})$/i.test(part))?.toUpperCase();
  return region && TRADITIONAL_REGIONS.has(region) ? "zh-Hant" : "zh-Hans";
}

/**
 * The first shipped locale the browser's preferred languages ask for, in their order; `null` if none
 * does. A known but not yet shipped locale (e.g. Korean before its copy lands) is skipped, so the next
 * preference or the default applies.
 */
export function detectLocale(languages: readonly string[]): Locale | null {
  for (const tag of languages) {
    const known = knownLocaleOf(tag);
    if (isLocale(known)) return known;
  }
  return null;
}

function browserLanguages(): readonly string[] {
  const nav = globalThis.navigator;
  if (!nav) return [];
  if (Array.isArray(nav.languages) && nav.languages.length > 0) return nav.languages;
  return nav.language ? [nav.language] : [];
}

/**
 * The display language to start with: the user's stored choice (a manual switch always wins), else the
 * browser's preferred languages, else `DEFAULT_LOCALE`. Storage may be unavailable (private mode,
 * blocked): then the browser languages decide.
 */
export function readStoredLocale(): Locale {
  try {
    const stored = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // Fall through to the browser's languages.
  }
  return detectLocale(browserLanguages()) ?? DEFAULT_LOCALE;
}

interface LocaleContextValue {
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => void;
}

const LocaleContext = createContext<LocaleContextValue>({ locale: "ja", setLocale: () => {} });

export function LocaleProvider({
  children,
  initial,
}: {
  children: ReactNode;
  /** Test seam; defaults to the stored choice. */
  initial?: Locale;
}) {
  const [locale, setState] = useState<Locale>(() => initial ?? readStoredLocale());
  const setLocale = useCallback((next: Locale) => {
    setState(next);
    try {
      globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Not persisted; the choice still applies to this page.
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  // Plain `createElement`: this module is also imported by non-JSX copy modules.
  return createElement(LocaleContext, { value: { locale, setLocale } }, children);
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

/** The current language's value of a `Localized` copy object. */
export function useCopy<T>(copy: Localized<T>): T {
  return copy[useLocale().locale];
}
