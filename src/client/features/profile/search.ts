import type { Region } from "../../../shared/schemas";
import { NAME_ORDER } from "../../geo/names";
import { LOCALES, type Locale } from "../../i18n/locale";
import { COUNTRY_ALIASES } from "./aliases";
import { OTHER_REGION, regionLabel, regionOptions } from "./labels";

/**
 * Search for the country / region and subdivision comboboxes (UI-09). Pure and local: the typed text is
 * only compared with fixed names (every shipped display language, the ISO code, reviewed aliases) and is
 * never rendered as markup, submitted or stored.
 */

/** A name an option can be found by, with the language it is written in (none for a code). */
export interface SearchName {
  readonly text: string;
  readonly lang?: string | undefined;
}

export interface SearchItem<T extends string> {
  readonly value: T;
  /** The name shown, in the display language; matches here are preferred. */
  readonly label: string;
  /** Every other name it is found by. */
  readonly names: readonly SearchName[];
  /** Kept after every other match ("Other"). */
  readonly last?: boolean | undefined;
}

export interface SearchResult<T extends string> {
  readonly item: SearchItem<T>;
  /** The name that matched when it is not the shown label (another language, an alias, the code). */
  readonly hint?: SearchName | undefined;
}

/**
 * Case-, width- and accent-insensitive form: NFKC folds full / half width, then Latin combining marks
 * are dropped ("Hokkaidō" → "hokkaido"). Kana voicing marks are kept, so "が" never equals "か".
 */
export function normalizeForSearch(text: string): string {
  return text
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .normalize("NFC")
    .replace(/[‘’ʼ`]/g, "'")
    .toLowerCase()
    .trim();
}

/** 0 exact, 1 prefix (of the name or of one of its words), 2 anywhere inside; -1 no match. */
function rank(name: string, query: string): number {
  const normalized = normalizeForSearch(name);
  if (normalized === query) return 0;
  if (normalized.startsWith(query)) return 1;
  const at = normalized.indexOf(query);
  if (at < 0) return -1;
  for (let i = at; i >= 0; i = normalized.indexOf(query, i + 1)) {
    if (/[\s\-(/'’.]/.test(normalized[i - 1] ?? "")) return 1;
  }
  return 2;
}

/**
 * The items matching `query`: exact matches first, then prefixes, then anything containing it, each in
 * the given (display) order; `last` items after all of them. An empty query returns every item.
 */
export function searchItems<T extends string>(
  items: readonly SearchItem<T>[],
  query: string,
): SearchResult<T>[] {
  const q = normalizeForSearch(query);
  if (q === "") return items.map((item) => ({ item }));
  const found: { result: SearchResult<T>; rank: number; index: number; last: boolean }[] = [];
  items.forEach((item, index) => {
    let best = rank(item.label, q);
    let hint: SearchName | undefined;
    for (const name of item.names) {
      const r = rank(name.text, q);
      if (r >= 0 && (best < 0 || r < best)) {
        best = r;
        hint = name;
      }
    }
    if (best < 0) return;
    found.push({ result: { item, hint }, rank: best, index, last: item.last === true });
  });
  found.sort((a, b) => Number(a.last) - Number(b.last) || a.rank - b.rank || a.index - b.index);
  return found.map(({ result }) => result);
}

const countryItemsCache = new Map<Locale, readonly SearchItem<Region>[]>();

/** Every country / region in display order ("Other" last), findable in every shipped language. */
export function countrySearchItems(locale: Locale): readonly SearchItem<Region>[] {
  const cached = countryItemsCache.get(locale);
  if (cached) return cached;
  const items = regionOptions(locale).map((code): SearchItem<Region> => {
    if (code === "other") {
      return {
        value: code,
        label: OTHER_REGION[locale],
        names: LOCALES.map((lang) => ({ text: OTHER_REGION[lang], lang })),
        last: true,
      };
    }
    return {
      value: code,
      label: regionLabel(code, locale),
      names: [
        ...LOCALES.map((lang) => ({ text: regionLabel(code, lang), lang })),
        { text: code },
        ...(COUNTRY_ALIASES[code] ?? []),
      ],
    };
  });
  countryItemsCache.set(locale, items);
  return items;
}

/** Subdivisions in display order, findable by their names in every shipped language and their code. */
export function subdivisionSearchItems<T extends string>(
  options: readonly T[],
  names: ReadonlyMap<string, string>,
  allNames: ReadonlyMap<string, readonly string[]>,
): SearchItem<T>[] {
  return options.map((code) => ({
    value: code,
    label: names.get(code) ?? code,
    names: [
      ...(allNames.get(code) ?? []).map((text, i) => ({ text, lang: NAME_ORDER[i] })),
      { text: code },
    ],
  }));
}
