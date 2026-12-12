import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatClock,
  formatCount,
  pluralCategory,
  turnstileLanguage,
} from "../../../src/client/i18n/format";
import {
  DEFAULT_LOCALE,
  detectLocale,
  KNOWN_LOCALES,
  knownLocaleOf,
  LOCALE_NAMES,
  LOCALE_STORAGE_KEY,
  LOCALES,
  LocaleProvider,
  readStoredLocale,
  useLocale,
} from "../../../src/client/i18n/locale";
import { MATCH_LOCALES } from "../../../src/shared/schemas";

// I18N-01: display-language detection, fallback, the locale list, format helpers, and the check that
// every copy object is complete in every shipped locale.

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

function ShowLocale() {
  return <p>{useLocale().locale}</p>;
}

describe("knownLocaleOf", () => {
  it.each([
    ["ja", "ja"],
    ["ja-JP", "ja"],
    ["en", "en"],
    ["en-GB", "en"],
    ["EN-us", "en"],
    ["ko", "ko"],
    ["ko-KR", "ko"],
    ["zh", "zh-Hans"],
    ["zh-CN", "zh-Hans"],
    ["zh-SG", "zh-Hans"],
    ["zh-Hans", "zh-Hans"],
    ["zh-Hans-HK", "zh-Hans"],
    ["zh-TW", "zh-Hant"],
    ["zh-HK", "zh-Hant"],
    ["zh-MO", "zh-Hant"],
    ["zh-Hant", "zh-Hant"],
    ["zh-Hant-CN", "zh-Hant"],
    ["zh_TW", "zh-Hant"],
    ["fr-FR", null],
    ["", null],
    ["*", null],
    ["x-klingon", null],
  ] as const)("%j → %j", (tag, expected) => {
    expect(knownLocaleOf(tag)).toBe(expected);
  });
});

describe("detectLocale", () => {
  it("takes the first preferred language that ships", () => {
    expect(detectLocale(["fr", "en-US", "ja"])).toBe("en");
    expect(detectLocale(["ja-JP", "en"])).toBe("ja");
  });

  it("skips known languages that do not ship yet, then falls back", () => {
    for (const tag of ["ko-KR", "zh-TW", "zh-CN"]) {
      const known = knownLocaleOf(tag);
      if (known && !(LOCALES as readonly string[]).includes(known)) {
        expect(detectLocale([tag])).toBeNull();
        expect(detectLocale([tag, "en"])).toBe("en");
      }
    }
    expect(detectLocale([])).toBeNull();
    expect(detectLocale(["de", "fr"])).toBeNull();
  });
});

describe("readStoredLocale", () => {
  const languages = (list: string[]) =>
    vi.spyOn(navigator, "languages", "get").mockReturnValue(list);

  it("prefers the stored manual choice over the browser", () => {
    languages(["en-US"]);
    localStorage.setItem(LOCALE_STORAGE_KEY, "ja");
    expect(readStoredLocale()).toBe("ja");
  });

  it("uses the browser's languages when nothing valid is stored", () => {
    languages(["en-US", "ja"]);
    expect(readStoredLocale()).toBe("en");
    localStorage.setItem(LOCALE_STORAGE_KEY, "klingon");
    expect(readStoredLocale()).toBe("en");
  });

  it("falls back to the default, also when storage throws", () => {
    languages(["de-DE"]);
    expect(readStoredLocale()).toBe(DEFAULT_LOCALE);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    languages(["en"]);
    expect(readStoredLocale()).toBe("en");
  });

  it("starts the provider in the detected language and sets <html lang>", () => {
    languages(["en-AU"]);
    render(
      <LocaleProvider>
        <ShowLocale />
      </LocaleProvider>,
    );
    expect(screen.getByText("en")).toBeTruthy();
    expect(document.documentElement.lang).toBe("en");
    // Detection alone stores nothing: only a manual switch is remembered.
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });
});

describe("locale list", () => {
  it("ships a subset of the known locales, which the server accepts as matching hints", () => {
    expect([...KNOWN_LOCALES]).toEqual([...MATCH_LOCALES]);
    for (const locale of LOCALES) expect(KNOWN_LOCALES).toContain(locale);
    expect(LOCALES).toContain(DEFAULT_LOCALE);
  });

  it("names every language in itself", () => {
    expect(LOCALE_NAMES).toEqual({
      ja: "日本語",
      en: "English",
      ko: "한국어",
      "zh-Hans": "简体中文",
      "zh-Hant": "繁體中文",
    });
  });
});

describe("format helpers", () => {
  it("groups counts in each language", () => {
    expect(formatCount(12345, "ja")).toBe("12,345");
    expect(formatCount(12345, "en")).toBe("12,345");
    expect(formatCount(0, "ko")).toBe("0");
    expect(formatCount(1, "zh-Hant")).toBe("1");
  });

  it("gives plural categories", () => {
    expect(pluralCategory(1, "en")).toBe("one");
    expect(pluralCategory(2, "en")).toBe("other");
    expect(pluralCategory(1, "ja")).toBe("other");
  });

  it("formats remaining time as m:ss, rounding up", () => {
    expect(formatClock(300_000)).toBe("5:00");
    expect(formatClock(272_000)).toBe("4:32");
    expect(formatClock(271_001)).toBe("4:32");
    expect(formatClock(5_000)).toBe("0:05");
    expect(formatClock(1)).toBe("0:01");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(-5)).toBe("0:00");
    expect(formatClock(Number.NaN)).toBe("0:00");
    expect(formatClock(720_000)).toBe("12:00");
  });

  it("maps display languages to Turnstile's codes", () => {
    expect(KNOWN_LOCALES.map(turnstileLanguage)).toEqual(["ja", "en", "ko", "zh-cn", "zh-tw"]);
  });
});

// --- copy completeness ---

const LOCALIZED_DECLARATION = /^(export )?const (\w+): Localized</gm;

// Every client source file, as text and as a module (Vite globs, so no Node APIs in this project).
const SOURCES = import.meta.glob<string>("../../../src/client/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});
// Lazy, so only the copy files are loaded (not the entry point, which mounts the app).
const MODULES = import.meta.glob<Record<string, unknown>>("../../../src/client/**/*.{ts,tsx}");
const copyFiles = Object.keys(SOURCES).filter((path) =>
  new RegExp(LOCALIZED_DECLARATION.source, "m").test(SOURCES[path] as string),
);

/** Every string leaf (functions are called with sample arguments), keyed by its path. */
function leaves(value: unknown, path = ""): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (typeof value === "function") {
    out.set(path, (value as (...args: unknown[]) => unknown)("x", 2));
  } else if (value !== null && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      for (const [p, v] of leaves(inner, `${path}.${key}`)) out.set(p, v);
    }
  } else {
    out.set(path, value);
  }
  return out;
}

describe("copy completeness", () => {
  it("finds the copy modules", () => {
    expect(copyFiles.length).toBeGreaterThanOrEqual(14);
  });

  it.each(copyFiles.map((path) => [path.replace("../../../src/client/", ""), path]))(
    "%s: every Localized copy is exported, complete and non-empty in every locale",
    async (_name, path) => {
      const source = SOURCES[path] as string;
      const declared = [...source.matchAll(LOCALIZED_DECLARATION)].map((m) => [m[1], m[2]]);
      const module = await (MODULES[path] as () => Promise<Record<string, unknown>>)();
      for (const [exported, name] of declared) {
        expect(exported, `${name} must be exported so this test can check it`).toBe("export ");
        const copy = module[name as string] as Record<string, unknown>;
        expect(Object.keys(copy).sort(), name).toEqual([...LOCALES].sort());
        const reference = leaves(copy[DEFAULT_LOCALE]);
        for (const locale of LOCALES) {
          const values = leaves(copy[locale]);
          // A locale may add keys (e.g. a note shown only in English), never miss one.
          // \`null\` in one locale may stand for an object in another (e.g. English-only titles).
          const missing = [...reference.keys()].filter(
            (key) => !values.has(key) && ![...values.keys()].some((k) => k.startsWith(`${key}.`)),
          );
          expect(missing, `${name}.${locale}: missing copy`).toEqual([]);
          for (const [key, value] of values) {
            if (typeof value === "string") {
              expect(value.trim(), `${name}.${locale}${key} is empty`).not.toBe("");
            }
          }
        }
      }
    },
  );
});
