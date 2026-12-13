import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generate, NAME_LOCALES } from "../../scripts/geo/build";
import { ALSO_COUNTRIES, LABEL_ITEMS, SUBDIVISION_TYPE } from "../../scripts/geo/config";
import {
  COUNTRY_CODES,
  isCountryCode,
  isSubdivisionOf,
  SUBDIVISION_TYPES,
  subdivisionsOf,
  subdivisionTypeOf,
} from "../../src/shared/geo";

// GEO-01: the country / subdivision dataset (docs/geo-data.md).

const root = resolve(import.meta.dirname, "../..");
const generatedDir = resolve(root, "src/shared/geo/generated");
const snapshot = JSON.parse(
  readFileSync(resolve(root, "data/geo/wikidata-subdivisions.json"), "utf8"),
) as { retrieved: string; query: string; entries: Record<string, Record<string, string>> };

function names(country: string): Record<string, string[]> {
  return JSON.parse(readFileSync(resolve(generatedDir, `names/${country}.json`), "utf8"));
}

describe("reproducibility", () => {
  it("the committed files are exactly what the generator makes from the committed inputs", () => {
    const { files } = generate();
    const committed = [
      "regions.ts",
      ...readdirSync(resolve(generatedDir, "names")).map((name) => `names/${name}`),
    ].sort();
    expect(committed).toEqual(Object.keys(files).sort());
    for (const [name, content] of Object.entries(files)) {
      expect(readFileSync(resolve(generatedDir, name), "utf8"), name).toBe(content);
    }
  });

  it("the snapshot records its source, date and query", () => {
    expect(snapshot.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(snapshot.query).toContain("wdt:P300");
  });
});

describe("countries", () => {
  it("are the current ISO 3166-1 alpha-2 codes, without reserved or deprecated ones", () => {
    expect(COUNTRY_CODES.length).toBe(249);
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    for (const code of COUNTRY_CODES) expect(code).toMatch(/^[A-Z]{2}$/);
    for (const code of ["JP", "US", "TW", "HK", "MO", "PR", "XK" as string]) {
      expect(isCountryCode(code), code).toBe(code !== "XK");
    }
    // Reserved, user-assigned, deprecated, or not a string.
    for (const code of ["EU", "ZZ", "QO", "AA", "YU", "AN", "SU", "jp", "other", 1, null]) {
      expect(isCountryCode(code), String(code)).toBe(false);
    }
  });
});

describe("subdivisions", () => {
  const COVERAGE: Record<string, number> = {
    JP: 47, // prefectures
    US: 51, // 50 states + DC
    CA: 13, // provinces and territories
    KR: 17,
    CN: 31, // without HK, MO, TW (countries in ISO 3166-1)
    TW: 22,
    AU: 8,
    GB: 4, // constituent countries
    FR: 13, // current metropolitan regions; overseas ones are countries in ISO 3166-1
    DE: 16,
    IN: 36,
    BR: 27,
    ID: 38, // provinces
    ES: 19, // autonomous communities and cities
  };

  it.each(Object.entries(COVERAGE))("%s has its %i main subdivisions", (country, count) => {
    const codes = subdivisionsOf(country);
    expect(codes).toHaveLength(count);
    for (const code of codes) expect(code).toMatch(new RegExp(`^${country}-[A-Z0-9]{1,3}$`));
  });

  it("uses the expected codes for spot checks", () => {
    expect(subdivisionsOf("JP")[0]).toBe("JP-01");
    expect(subdivisionsOf("JP")).toContain("JP-47");
    expect(subdivisionsOf("US")).toContain("US-DC");
    expect(subdivisionsOf("US")).not.toContain("US-PR");
    expect(subdivisionsOf("FR")).toContain("FR-IDF");
    expect(subdivisionsOf("FR")).not.toContain("FR-75C");
    expect(subdivisionsOf("ID")).toContain("ID-JK");
    expect(subdivisionsOf("ID")).not.toContain("ID-JW");
    expect(subdivisionsOf("GB")).toEqual(["GB-ENG", "GB-NIR", "GB-SCT", "GB-WLS"]);
    expect(subdivisionsOf("CN")).not.toContain("CN-TW");
  });

  it("every subdivision belongs to exactly one country, and never one that is a country itself", () => {
    const owner = new Map<string, string>();
    for (const country of COUNTRY_CODES) {
      for (const code of subdivisionsOf(country)) {
        expect(owner.has(code), code).toBe(false);
        owner.set(code, country);
        expect(code.startsWith(`${country}-`)).toBe(true);
      }
    }
    expect(owner.size).toBeGreaterThan(3000);
    for (const [country, codes] of Object.entries(ALSO_COUNTRIES)) {
      for (const code of codes) expect(owner.has(code), `${country}: ${code}`).toBe(false);
    }
  });

  it("validates membership strictly", () => {
    expect(isSubdivisionOf("JP", "JP-13")).toBe(true);
    expect(isSubdivisionOf("US", "JP-13")).toBe(false);
    expect(isSubdivisionOf("JP", "JP-48")).toBe(false);
    expect(isSubdivisionOf("JP", "jp-13")).toBe(false);
    expect(isSubdivisionOf("JP", 13)).toBe(false);
    expect(isSubdivisionOf("ZZ", "ZZ-01")).toBe(false);
    expect(isSubdivisionOf("__proto__", "__proto__-X")).toBe(false);
    expect(subdivisionsOf("toString")).toEqual([]);
    // Deprecated CLDR codes are not offered (cn11 → cnbj).
    expect(isSubdivisionOf("CN", "CN-11")).toBe(false);
    expect(isSubdivisionOf("CN", "CN-BJ")).toBe(true);
  });

  it("has a type for every country with subdivisions, from the fixed list", () => {
    expect(subdivisionTypeOf("JP")).toBe("prefecture");
    expect(subdivisionTypeOf("US")).toBe("state");
    expect(subdivisionTypeOf("IT")).toBe("region");
    for (const country of Object.keys(SUBDIVISION_TYPE)) {
      expect(subdivisionsOf(country).length, country).toBeGreaterThan(0);
    }
    for (const country of COUNTRY_CODES) {
      expect(SUBDIVISION_TYPES).toContain(subdivisionTypeOf(country));
    }
  });

  it("keeps the server code list small", () => {
    const size = readFileSync(resolve(generatedDir, "regions.ts")).byteLength;
    expect(size).toBeLessThan(60_000);
  });
});

describe("names", () => {
  // Wikidata has no label in that locale for these; they show the English name (docs/geo-data.md).
  const KNOWN_GAPS = new Set([
    ...[
      "ID-KS",
      "ID-KU",
      "ID-NB",
      "ID-PS",
      "ID-SN",
      "ID-SR",
      "ID-SS",
      "ID-ST",
      "ID-YO",
      "ES-NC",
    ].map((code) => `${code} zh-Hant`),
    "US-AZ es",
    "TW-LIE es",
    "US-AZ fr",
    "ID-AC fr",
    "TW-LIE th",
  ]);

  it("exist for every subdivision in every locale, as plain single-line text", () => {
    for (const country of COUNTRY_CODES) {
      const codes = subdivisionsOf(country);
      if (codes.length === 0) continue;
      const file = names(country);
      expect(Object.keys(file), country).toEqual([...codes]);
      for (const tuple of Object.values(file)) {
        expect(tuple).toHaveLength(NAME_LOCALES.length);
        for (const name of tuple) {
          expect(name.trim()).toBe(name);
          expect(name).not.toBe("");
          expect(name).not.toMatch(/[<>\n\r\t]/);
        }
      }
    }
  });

  it("come from the locale itself for the listed countries (only documented gaps fall back)", () => {
    const gaps: string[] = [];
    for (const country of [
      "JP",
      "US",
      "CA",
      "KR",
      "CN",
      "TW",
      "AU",
      "GB",
      "FR",
      "DE",
      "IN",
      "BR",
      "ID",
      "ES",
    ]) {
      for (const code of subdivisionsOf(country)) {
        for (const locale of ["ja", "ko", "zh-Hans", "zh-Hant", "es", "fr", "th"]) {
          if (!snapshot.entries[code]?.[locale]) gaps.push(`${code} ${locale}`);
        }
      }
    }
    expect(new Set(gaps)).toEqual(KNOWN_GAPS);
  });

  it("are right for spot checks", () => {
    expect(names("JP")["JP-13"]).toEqual([
      "東京都",
      "Tokyo",
      "도쿄도",
      "东京都",
      "東京都",
      "Tokio",
      "Tokyo",
      "โตเกียว",
    ]);
    // Spanish and French list items start with a capital, even where Wikidata's label does not.
    expect(names("JP")["JP-27"]?.slice(5, 7)).toEqual([
      "Prefectura de Osaka",
      "Préfecture d'Osaka",
    ]);
    expect(names("TH")["TH-10"]?.[7]).toBe("กรุงเทพมหานคร");
    expect(names("KR")["KR-11"]?.[2]).toBe("서울특별시");
    expect(names("TW")["TW-TPE"]?.[4]).toBe("臺北市");
    expect(names("US")["US-DC"]?.[0]).toBe("ワシントンD.C.");
    for (const code of Object.keys(LABEL_ITEMS)) {
      expect(snapshot.entries[code]?.qid).toBe(LABEL_ITEMS[code]);
    }
  });
});
