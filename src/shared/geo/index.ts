/**
 * Countries (ISO 3166-1 alpha-2) and their main subdivisions (ISO 3166-2), GEO-01. Codes only: the
 * server validates against these, and the client shows names from `src/client/geo/names.ts`. Generated
 * from CLDR and Wikidata by `scripts/geo/build.ts` (docs/geo-data.md); nothing is fetched at runtime.
 */
import {
  COUNTRY_CODES,
  SUBDIVISION_SUFFIXES,
  SUBDIVISION_TYPE_OF,
  SUBDIVISION_TYPES,
} from "./generated/regions";

export { COUNTRY_CODES, SUBDIVISION_TYPES };
export type CountryCode = (typeof COUNTRY_CODES)[number];
export type SubdivisionType = (typeof SUBDIVISION_TYPES)[number];

const countrySet: ReadonlySet<string> = new Set(COUNTRY_CODES);
const subdivisionCache = new Map<string, readonly string[]>();

export function isCountryCode(value: unknown): value is CountryCode {
  return typeof value === "string" && countrySet.has(value);
}

/** A country's main subdivisions (`JP-13` …), sorted; empty for a country without any or an unknown code. */
export function subdivisionsOf(country: string): readonly string[] {
  const cached = subdivisionCache.get(country);
  if (cached) return cached;
  const suffixes = Object.hasOwn(SUBDIVISION_SUFFIXES, country)
    ? SUBDIVISION_SUFFIXES[country]
    : "";
  const codes = Object.freeze(
    suffixes ? suffixes.split(" ").map((suffix) => `${country}-${suffix}`) : [],
  );
  if (isCountryCode(country)) subdivisionCache.set(country, codes);
  return codes;
}

/** Whether `code` is one of `country`'s main subdivisions. */
export function isSubdivisionOf(country: string, code: unknown): boolean {
  return (
    typeof code === "string" &&
    code.startsWith(`${country}-`) &&
    isCountryCode(country) &&
    subdivisionsOf(country).includes(code)
  );
}

/** What the country calls its subdivisions (for the field's label); `region` unless curated. */
export function subdivisionTypeOf(country: string): SubdivisionType {
  return (Object.hasOwn(SUBDIVISION_TYPE_OF, country) && SUBDIVISION_TYPE_OF[country]) || "region";
}
