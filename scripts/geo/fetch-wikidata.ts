/**
 * Refresh the committed Wikidata snapshot of subdivision names (GEO-01, docs/geo-data.md). Dev-time
 * only and run by hand (`node scripts/geo/fetch-wikidata.ts`); the app and the generator never fetch
 * anything. Wikidata is CC0. The snapshot records the date and the exact query, so a refresh is
 * reviewed as a diff.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { LABEL_ITEMS } from "./config.ts";
import { subdivisions } from "./select.ts";

const ENDPOINT = "https://query.wikidata.org/sparql";
/** Wikidata labels kept: the app's languages and the Chinese variants used as fallbacks. */
export const LABEL_LANGUAGES = [
  "en",
  "ja",
  "ko",
  "zh-hans",
  "zh-hant",
  "zh-cn",
  "zh-tw",
  "zh-hk",
  "zh",
  "es",
  "fr",
  "th",
];

const codes = Object.values(subdivisions()).flat();

// Items holding an ISO 3166-2 code (P300, best rank only), with whether they are dissolved (P576), plus
// the main items of LABEL_ITEMS. CLDR decides which codes are current; Wikidata only supplies names.
const QUERY = `SELECT ?item ?code ?dissolved ?lang ?label WHERE {
  {
    VALUES ?code { ${codes.map((code) => `"${code}"`).join(" ")} }
    ?item wdt:P300 ?code .
    OPTIONAL { ?item wdt:P576 ?dissolved }
  } UNION {
    VALUES (?code ?item) { ${Object.entries(LABEL_ITEMS)
      .map(([code, qid]) => `("${code}" wd:${qid})`)
      .join(" ")} }
  }
  OPTIONAL {
    ?item rdfs:label ?label .
    BIND(LANG(?label) AS ?lang)
    FILTER(?lang IN (${LABEL_LANGUAGES.map((lang) => `"${lang}"`).join(", ")}))
  }
}`;

interface Binding {
  item: { value: string };
  code: { value: string };
  dissolved?: { value: string };
  lang?: { value: string };
  label?: { value: string };
}

const response = await fetch(ENDPOINT, {
  method: "POST",
  headers: {
    Accept: "application/sparql-results+json",
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": "chatpop-geo-snapshot/1.0 (open-source dev-time data build)",
  },
  body: new URLSearchParams({ query: QUERY }),
});
if (!response.ok) throw new Error(`Wikidata answered ${response.status}`);
const bindings = ((await response.json()) as { results: { bindings: Binding[] } }).results.bindings;

// Several items can share a code (e.g. a region and its government). Order: the LABEL_ITEMS item, then
// items not dissolved, then the most labels, then the lowest Q number, so the choice is stable. Later
// items only fill labels the first one lacks.
const byCode = new Map<string, Map<string, Record<string, string>>>();
const dissolved = new Set<string>();
for (const row of bindings) {
  const qid = row.item.value.replace("http://www.wikidata.org/entity/", "");
  const items = byCode.get(row.code.value) ?? new Map<string, Record<string, string>>();
  const labels = items.get(qid) ?? {};
  if (row.lang && row.label) labels[row.lang.value] = row.label.value;
  if (row.dissolved) dissolved.add(qid);
  items.set(qid, labels);
  byCode.set(row.code.value, items);
}
/**
 * Wikidata language codes tried for each app language, in order. Chinese falls back across variants of
 * the same script only (a bare `zh` label may be in either script, so only Simplified uses it).
 */
export const LABEL_CHAINS = {
  en: ["en"],
  ja: ["ja"],
  ko: ["ko"],
  "zh-Hans": ["zh-hans", "zh-cn", "zh"],
  "zh-Hant": ["zh-hant", "zh-tw", "zh-hk"],
  es: ["es"],
  fr: ["fr"],
  th: ["th"],
} as const;

const entries: Record<
  string,
  { qid: string } & Partial<Record<keyof typeof LABEL_CHAINS, string>>
> = {};
for (const code of [...byCode.keys()].sort()) {
  const rank = (qid: string) => (LABEL_ITEMS[code] === qid ? 0 : dissolved.has(qid) ? 2 : 1);
  const items = [...(byCode.get(code) ?? new Map<string, Record<string, string>>()).entries()].sort(
    ([qa, la], [qb, lb]) =>
      rank(qa) - rank(qb) ||
      Object.keys(lb).length - Object.keys(la).length ||
      Number(qa.slice(1)) - Number(qb.slice(1)),
  );
  const [qid] = items[0] as [string, Record<string, string>];
  const labels = Object.assign({}, ...items.map(([, l]) => l).reverse()) as Record<string, string>;
  const entry: (typeof entries)[string] = { qid };
  for (const [locale, chain] of Object.entries(LABEL_CHAINS)) {
    const label = chain.map((lang) => labels[lang]).find((value) => value);
    if (label) entry[locale as keyof typeof LABEL_CHAINS] = label;
  }
  entries[code] = entry;
}

const snapshot = {
  source: "Wikidata (CC0 1.0)",
  endpoint: ENDPOINT,
  retrieved: new Date().toISOString().slice(0, 10),
  query: QUERY.replace(
    /VALUES \?code \{[^}]*\}/,
    "VALUES ?code { …the codes from scripts/geo/select.ts… }",
  ),
  entries,
};
const out = resolve(import.meta.dirname, "../../data/geo/wikidata-subdivisions.json");
// One line per code, so a refresh reads as a per-place diff.
const { entries: _, ...header } = snapshot;
const lines = Object.entries(entries).map(
  ([code, entry]) => `  ${JSON.stringify(code)}: ${JSON.stringify(entry)}`,
);
writeFileSync(
  out,
  `${JSON.stringify(header, null, 2).replace(/\n}$/, "")},\n  "entries": {\n  ${lines.join(",\n  ")}\n  }\n}\n`,
);
console.log(`${Object.keys(entries).length} of ${codes.length} codes → ${out}`);
