import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

/**
 * Display language (the top screen's switch, top right). Japanese is the default and the language of
 * the legal texts; English covers every screen's interface. The choice is a UI preference, kept in
 * `localStorage` under one key and nothing else: no profile or chat data is stored.
 */
export const LOCALES = ["ja", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** A value in every display language. */
export type Localized<T> = Readonly<Record<Locale, T>>;

export const LOCALE_STORAGE_KEY = "chatpop.locale";

export const LOCALE_NAMES: Localized<string> = { ja: "日本語", en: "English" };

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** The stored choice, else Japanese. Storage may be unavailable (private mode, blocked): then Japanese. */
export function readStoredLocale(): Locale {
  try {
    const stored = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : "ja";
  } catch {
    return "ja";
  }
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
