import type { KnownLocale } from "../i18n/locale";

/**
 * Subdivision names per display language (GEO-01), loaded per country when it is chosen: each
 * country's names are a separate chunk (`import.meta.glob`, lazy), so the first screen loads none of
 * them. Order inside each tuple is `NAME_LOCALES` of `scripts/geo/build.ts`.
 */
export const NAME_ORDER: readonly KnownLocale[] = [
  "ja",
  "en",
  "ko",
  "zh-Hans",
  "zh-Hant",
  "es",
  "fr",
  "th",
];

type NameFile = Record<string, readonly string[]>;
const files = import.meta.glob<NameFile>("../../shared/geo/generated/names/*.json", {
  import: "default",
});

const loaded = new Map<string, Promise<NameFile | null>>();

function load(country: string): Promise<NameFile | null> {
  const cached = loaded.get(country);
  if (cached) return cached;
  const loader = /^[A-Z]{2}$/.test(country)
    ? files[`../../shared/geo/generated/names/${country}.json`]
    : undefined;
  const promise = loader ? loader() : Promise.resolve(null);
  loaded.set(country, promise);
  // A failed load (offline) is not cached, so choosing the country again retries.
  promise.catch(() => loaded.delete(country));
  return promise;
}

/**
 * The names of `country`'s subdivisions in `locale`, keyed by ISO 3166-2 code; empty for a country
 * without subdivisions. Rejects if the chunk cannot be loaded.
 */
export async function subdivisionNames(
  country: string,
  locale: KnownLocale,
): Promise<ReadonlyMap<string, string>> {
  const file = await load(country);
  const index = NAME_ORDER.indexOf(locale);
  return new Map(Object.entries(file ?? {}).map(([code, names]) => [code, names[index] ?? code]));
}

/**
 * Every name of `country`'s subdivisions, keyed by ISO 3166-2 code, in `NAME_ORDER` (UI-09: the
 * subdivision field is searchable in every shipped language). Same chunk and cache as
 * `subdivisionNames`; empty for a country without subdivisions.
 */
export async function subdivisionNameTable(
  country: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const file = await load(country);
  return new Map(Object.entries(file ?? {}));
}
