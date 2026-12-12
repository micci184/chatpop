/**
 * Which countries and subdivisions the dataset holds (GEO-01), read from the pinned CLDR packages and
 * the curation rules in `config.ts`. Shared by the Wikidata snapshot fetch and the generator, so both
 * work on the same code list.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ALSO_COUNTRIES, EXCLUDED_COUNTRIES, EXPAND_ONE_LEVEL } from "./config.ts";

const require = createRequire(import.meta.url);
const readJson = (specifier: string): unknown =>
  JSON.parse(readFileSync(require.resolve(specifier), "utf8"));

interface Supplemental<T> {
  supplemental: T;
}
type Containment = Record<string, { _contains: string[] }>;

const containment = (
  readJson("cldr-core/supplemental/subdivisionContainment.json") as Supplemental<{
    subdivisionContainment: Containment;
  }>
).supplemental.subdivisionContainment;
const aliases = (
  readJson("cldr-core/supplemental/aliases.json") as Supplemental<{
    metadata: { alias: Record<string, Record<string, unknown>> };
  }>
).supplemental.metadata.alias;
const codeMappings = (
  readJson("cldr-core/supplemental/codeMappings.json") as Supplemental<{
    codeMappings: Record<string, { _numeric?: string }>;
  }>
).supplemental.codeMappings;

/** CLDR's `jp13` → ISO 3166-2 `JP-13`. */
export function isoOf(cldrId: string): string {
  return `${cldrId.slice(0, 2).toUpperCase()}-${cldrId.slice(2).toUpperCase()}`;
}

/** ISO `JP-13` → CLDR `jp13`. */
export function cldrIdOf(iso: string): string {
  return iso.replace("-", "").toLowerCase();
}

const PRIVATE_USE = /^(AA|Q[M-Z]|X[A-Z]|ZZ)$/;

/** Current ISO 3166-1 alpha-2 codes: CLDR codes with a numeric code, minus private use and aliases. */
export function countries(): string[] {
  const territoryAlias = aliases.territoryAlias ?? {};
  return Object.keys(codeMappings)
    .filter(
      (code) =>
        /^[A-Z]{2}$/.test(code) &&
        codeMappings[code]?._numeric !== undefined &&
        !PRIVATE_USE.test(code) &&
        !(code in territoryAlias) &&
        !EXCLUDED_COUNTRIES.includes(code),
    )
    .sort();
}

/** Each country's main subdivisions (ISO 3166-2 codes, sorted); countries without any are left out. */
export function subdivisions(): Record<string, string[]> {
  const deprecated = aliases.subdivisionAlias ?? {};
  const out: Record<string, string[]> = {};
  for (const country of countries()) {
    let ids = containment[country]?._contains ?? [];
    if (EXPAND_ONE_LEVEL.includes(country)) {
      ids = ids.flatMap((id) => containment[id]?._contains ?? [id]);
    }
    const excluded = new Set(ALSO_COUNTRIES[country] ?? []);
    const codes = ids
      .filter((id) => !(id in deprecated))
      .map(isoOf)
      .filter((code) => code.startsWith(`${country}-`) && !excluded.has(code))
      .sort();
    if (codes.length > 0) out[country] = [...new Set(codes)];
  }
  return out;
}
