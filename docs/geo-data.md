# Country and subdivision data (GEO-01)

The profile's "country / region" and its main subdivision (#96) use a static dataset generated at development time
and committed. Nothing is fetched at runtime, and the dataset contains no personal data. Plan:
[feature-expansion-plan.md §4.1](feature-expansion-plan.md).

## What it holds

| Part | Where | Size | Used by |
|---|---|---|---|
| 249 current ISO 3166-1 alpha-2 codes | `src/shared/geo/generated/regions.ts` (`COUNTRY_CODES`) | 15 kB with the next row | server validation and the client |
| 3,589 ISO 3166-2 codes: the main subdivisions of 200 countries | same file (`SUBDIVISION_SUFFIXES`), with each country's subdivision type | | server validation and the client |
| Subdivision names in `ja`, `en`, `ko`, `zh-Hans`, `zh-Hant`, `es`, `fr`, `th` | `src/shared/geo/generated/names/<country>.json` | 619 kB in all, 0.3–41 kB each | client only, one chunk per country loaded when it is chosen (`src/client/geo/names.ts`) |

Country names are not shipped: the client uses the browser's `Intl.DisplayNames(locale, { type: "region" })`.

**Search (UI-09).** The country / region and subdivision fields on the top screen are searchable
(`src/client/features/profile/search.ts`). A country is found by its name in every shipped display language
(`Intl.DisplayNames`), its ISO code and a short reviewed alias list (`src/client/features/profile/aliases.ts`: short
forms the names do not contain, such as `USA`, `UK`, `한국`, `南韩`, about 20 countries; extended on request, each
alias with its language). A subdivision is found by its name in every shipped language (the same per-country chunk)
and its ISO 3166-2 code. Matching is substring, case-, width- and Latin-accent-insensitive (NFKC, combining marks
dropped, kana voicing kept); exact matches first, then prefixes (of the name or a word), then the rest, each in
display order, with "Other" last. Only these fixed lists are offered: the typed text is never submitted, stored or
rendered as markup. A new display language (#98) adds its names to the chunks and its short forms to the aliases.
`src/shared/geo/index.ts` is the API (`isCountryCode`, `subdivisionsOf`, `isSubdivisionOf`, `subdivisionTypeOf`).

## Sources

| Source | Version | License | What is taken |
|---|---|---|---|
| Unicode CLDR, npm `cldr-core` and `cldr-subdivisions-full` (devDependencies) | 49.0.0 | Unicode-3.0 | Country codes (`codeMappings`, minus private-use codes, territory aliases and `EU`); each country's subdivisions (`subdivisionContainment`, minus deprecated `subdivisionAlias` codes); English subdivision names |
| Wikidata, SPARQL endpoint | snapshot in `data/geo/wikidata-subdivisions.json` (date and query recorded inside) | CC0-1.0 | Labels of the item holding each ISO 3166-2 code (P300) in Japanese, Korean, Simplified and Traditional Chinese, Spanish, French and Thai (and English as a fallback) |

The Unicode notice ships in `THIRD_PARTY_LICENSES.txt` ([licenses.md](licenses.md#data)).

## Curation rules

All rules are in `scripts/geo/config.ts`, so every deviation from CLDR is visible in one place:

- **Main level**: a country's direct children in CLDR. Indonesia is expanded one level (provinces instead of the
  seven geographical units). This gives, for example, Japan's 47 prefectures, the United States' 50 states and DC,
  Spain's autonomous communities and cities, the United Kingdom's constituent countries and France's current
  metropolitan regions.
- **No place twice**: subdivisions that are also ISO 3166-1 countries (e.g. `CN-TW`, `CN-HK`, `US-PR`, French
  overseas regions) are offered as countries only.
- **Deprecated codes** are excluded. CLDR decides which codes are current; Wikidata only supplies names. For example,
  `KR-29` (Gwangju) and `KR-46` (South Jeolla) are current in CLDR 49 although Wikidata dates their dissolution to
  2026-07-01; they stay until CLDR changes.
- **Names**: when several Wikidata items hold a code, the one not dissolved with the most labels wins, then the
  lowest Q number. `LABEL_ITEMS` names the main item where the code's own item is a thin duplicate (Delhi,
  Chandigarh, Washington D.C., Balearic Islands).
- **Subdivision type** (`prefecture`, `state`, `province`, `region`, `county`, `country`, `community`): set per
  country in `SUBDIVISION_TYPE`, `region` otherwise. The app translates these few keys (#96).

## Fallback and coverage

Each locale's name, in order: Wikidata label in that locale (Chinese: `zh-hans` → `zh-cn` → `zh` for Simplified,
`zh-hant` → `zh-tw` → `zh-hk` for Traditional; characters are never converted between scripts), then the CLDR
English name, then the Wikidata English label, then the code. English comes from CLDR first.

| Locale | Own name | English fallback |
|---|---|---|
| ja | 3,491 | 98 |
| ko | 3,461 | 128 |
| zh-Hans | 3,535 | 54 |
| zh-Hant | 2,416 | 1,173 |
| es | 3,483 | 106 |
| fr | 3,529 | 60 |
| th | 3,236 | 353 |

Spanish and French labels that start with a lowercase type word ("provincia de Ankara") are capitalized as list items
by the generator; nothing else is changed.

For Japan, the United States, Canada, Korea, China, Taiwan, Australia, the United Kingdom, France, Germany, India,
Brazil, Indonesia and Spain every name is in its own locale, except Traditional Chinese for nine Indonesian
provinces (`ID-KS`, `ID-KU`, `ID-NB`, `ID-PS`, `ID-SN`, `ID-SR`, `ID-SS`, `ID-ST`, `ID-YO`) and Navarre (`ES-NC`),
Spanish for Arizona (`US-AZ`) and Lienchiang (`TW-LIE`), French for Arizona and Aceh (`ID-AC`), and Thai for Lienchiang,
which have no such label on Wikidata. `tests/unit/geo.test.ts` fails if this list changes. Names are not reviewed by
native speakers.

## Updating

1. CLDR: bump `cldr-core` and `cldr-subdivisions-full` together (exact versions, past pnpm's minimum release age),
   record them in [dependencies.md](dependencies.md) and the table in [licenses.md](licenses.md#data).
2. Wikidata: `pnpm geo:fetch` rewrites the snapshot (one line per code) with today's date.
3. `pnpm geo:build` regenerates `src/shared/geo/generated/`.
4. Review the diff (codes added or removed, names changed), update the counts above, run `pnpm test`.
   `tests/unit/geo.test.ts` checks that the committed output is exactly what the generator makes, the integrity of
   the codes, the listed countries' coverage and the documented gaps.

Removing a code that live clients may send is a protocol change once the profile uses it (#96).
