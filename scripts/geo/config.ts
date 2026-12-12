/**
 * Curation rules for the country / subdivision dataset (GEO-01, docs/geo-data.md). The generator
 * (`scripts/geo/build.ts`) takes each country's direct children from CLDR `subdivisionContainment`;
 * the rules below are the only exceptions, so every deviation from CLDR is visible here.
 */

/** Not a country (ISO 3166-1 reserves it for the European Union). */
export const EXCLUDED_COUNTRIES: readonly string[] = ["EU"];

/**
 * Subdivisions that are also ISO 3166-1 countries. They are offered as countries (so a user in, e.g.,
 * Taiwan or Puerto Rico picks it directly) and left out of their parent's list, so no place appears twice.
 */
export const ALSO_COUNTRIES: Readonly<Record<string, readonly string[]>> = {
  CN: ["CN-HK", "CN-MO", "CN-TW"],
  FI: ["FI-01"],
  FR: [
    "FR-971",
    "FR-972",
    "FR-973",
    "FR-974",
    "FR-976",
    "FR-BL",
    "FR-CP",
    "FR-MF",
    "FR-NC",
    "FR-PF",
    "FR-PM",
    "FR-TF",
    "FR-WF",
  ],
  NL: ["NL-AW", "NL-BQ1", "NL-BQ2", "NL-BQ3", "NL-CW", "NL-SX"],
  NO: ["NO-21", "NO-22"],
  US: ["US-AS", "US-GU", "US-MP", "US-PR", "US-UM", "US-VI"],
};

/**
 * Countries whose CLDR direct children are groupings rather than the level people name: use the
 * children of those groupings instead (Indonesia: provinces, not the seven geographical units).
 */
export const EXPAND_ONE_LEVEL: readonly string[] = ["ID"];

/** What a country calls its main subdivisions; the app translates these few keys. */
export const SUBDIVISION_TYPES = [
  "prefecture",
  "state",
  "province",
  "region",
  "county",
  "country",
  "community",
] as const;
export type SubdivisionType = (typeof SUBDIVISION_TYPES)[number];

/** Per-country type; every other country with subdivisions uses `region`. */
export const SUBDIVISION_TYPE: Readonly<Record<string, SubdivisionType>> = {
  JP: "prefecture",
  US: "state",
  AU: "state",
  BR: "state",
  DE: "state",
  IN: "state",
  MX: "state",
  MY: "state",
  CA: "province",
  CN: "province",
  ID: "province",
  KR: "province",
  AR: "province",
  TH: "province",
  VN: "province",
  TW: "county",
  IE: "county",
  GB: "country",
  ES: "community",
};

/**
 * Codes whose ISO 3166-2 item on Wikidata is a thin duplicate of the place's main item: names come
 * from the main item listed here, and the code's own item only fills gaps.
 */
export const LABEL_ITEMS: Readonly<Record<string, string>> = {
  "ES-IB": "Q5765", // Balearic Islands
  "IN-CH": "Q43433", // Chandigarh
  "IN-DL": "Q1353", // Delhi
  "US-DC": "Q61", // Washington, D.C.
};
