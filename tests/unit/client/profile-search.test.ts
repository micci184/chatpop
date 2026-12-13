import { describe, expect, it } from "vitest";
import { COUNTRY_ALIASES } from "../../../src/client/features/profile/aliases";
import {
  countrySearchItems,
  normalizeForSearch,
  type SearchItem,
  searchItems,
  subdivisionSearchItems,
} from "../../../src/client/features/profile/search";
import { orderSubdivisions } from "../../../src/client/features/profile/subdivisions";
import { subdivisionNames, subdivisionNameTable } from "../../../src/client/geo/names";
import { LOCALES } from "../../../src/client/i18n/locale";
import { REGIONS } from "../../../src/shared/schemas";

// UI-09: searching the country / region and subdivision comboboxes.

const values = <T extends string>(items: readonly SearchItem<T>[], query: string) =>
  searchItems(items, query).map((result) => result.item.value);

describe("normalizeForSearch", () => {
  it("ignores case, width and Latin accents, but keeps kana voicing", () => {
    expect(normalizeForSearch("ＫＯＲ")).toBe("kor");
    expect(normalizeForSearch("Hokkaidō")).toBe("hokkaido");
    expect(normalizeForSearch("Côte d’Ivoire")).toBe("cote d'ivoire");
    expect(normalizeForSearch("ｶﾞ")).toBe("ガ");
    expect(normalizeForSearch("が")).not.toBe(normalizeForSearch("か"));
    expect(normalizeForSearch("  Japan ")).toBe("japan");
  });
});

describe("country search", () => {
  it("offers exactly the fixed region list, in display order, with Other last", () => {
    for (const locale of LOCALES) {
      const items = countrySearchItems(locale);
      expect(new Set(items.map((item) => item.value))).toEqual(new Set(REGIONS));
      expect(items.at(-1)?.value).toBe("other");
    }
  });

  it.each(["kor", "Korea", "韓国", "한국", "대한민국", "南韩", "韓國", "KR", "ｋｒ"])(
    "finds South Korea by %s, in any display language",
    (query) => {
      for (const locale of LOCALES) {
        expect(values(countrySearchItems(locale), query)).toContain("KR");
      }
    },
  );

  it("finds countries by aliases (USA, UK) and accents left out", () => {
    const ja = countrySearchItems("ja");
    expect(values(ja, "USA")[0]).toBe("US");
    expect(values(ja, "uk")[0]).toBe("GB");
    expect(values(countrySearchItems("en"), "cote")).toContain("CI");
    expect(values(ja, "Ivory")).toEqual(["CI"]);
  });

  it("ranks exact, then prefix (also of a word), then other matches, each in display order", () => {
    const en = countrySearchItems("en");
    // "Niger" is exact; "Nigeria" starts with it.
    expect(values(en, "niger").slice(0, 2)).toEqual(["NE", "NG"]);
    // A word start ("South Korea") ranks before a match inside a word.
    const korea = values(en, "korea");
    expect(korea.indexOf("KR")).toBeLessThan(2);
    // "an" matches inside many names: Japan (inside) comes after names starting with "An".
    const an = values(en, "an");
    expect(an.indexOf("AD")).toBeLessThan(an.indexOf("JP"));
  });

  it("keeps Other last, found by its name in every language", () => {
    for (const query of ["その他", "Other", "기타", "其他"]) {
      expect(values(countrySearchItems("ja"), query).at(-1)).toBe("other");
    }
    // "ot" also matches countries; Other still comes after them.
    const ot = values(countrySearchItems("en"), "ot");
    expect(ot.length).toBeGreaterThan(1);
    expect(ot.at(-1)).toBe("other");
  });

  it("shows which other-language name or alias matched, never for the shown name itself", () => {
    const [korea] = searchItems(countrySearchItems("en"), "한국");
    expect(korea?.item.value).toBe("KR");
    expect(korea?.hint).toEqual({ text: "한국", lang: "ko" });
    const [japan] = searchItems(countrySearchItems("en"), "jap");
    expect(japan?.hint).toBeUndefined();
  });

  it("returns nothing for text that names no country; typed text never becomes an option", () => {
    expect(values(countrySearchItems("ja"), "<b>xyz</b>")).toEqual([]);
    expect(values(countrySearchItems("ja"), "")).toHaveLength(REGIONS.length);
  });

  it("has a short, valid alias list", () => {
    const entries = Object.entries(COUNTRY_ALIASES);
    expect(entries.length).toBeLessThanOrEqual(25);
    for (const [code, aliases] of entries) {
      expect(REGIONS).toContain(code);
      for (const alias of aliases ?? []) expect(alias.text.trim()).toBe(alias.text);
    }
  });
});

describe("subdivision search", () => {
  it.each(["tok", "Tokyo", "東京", "도쿄", "东京", "JP-13"])(
    "finds Tokyo by %s once Japan is chosen",
    async (query) => {
      const names = await subdivisionNames("JP", "ko");
      const all = await subdivisionNameTable("JP");
      const items = subdivisionSearchItems(orderSubdivisions("JP", names, "ko"), names, all);
      expect(values(items, query)[0]).toBe("JP-13");
    },
  );

  it("finds Hokkaido without its macron, and only codes of the chosen country", async () => {
    const names = await subdivisionNames("JP", "en");
    const all = await subdivisionNameTable("JP");
    const items = subdivisionSearchItems(orderSubdivisions("JP", names, "en"), names, all);
    expect(values(items, "hokkaido")).toEqual(["JP-01"]);
    expect(items.every((item) => item.value.startsWith("JP-"))).toBe(true);
  });
});
