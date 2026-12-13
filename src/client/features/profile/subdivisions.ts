import { useEffect, useState } from "react";
import { type SubdivisionType, subdivisionsOf, subdivisionTypeOf } from "../../../shared/geo";
import { subdivisionNames } from "../../geo/names";
import type { Locale, Localized } from "../../i18n/locale";

/**
 * The second location field (GEO-02): what a country calls its main subdivisions, and their names in the
 * display language, loaded per country (`src/client/geo/names.ts`).
 */

export const SUBDIVISION_TYPE_LABELS: Localized<Record<SubdivisionType, string>> = {
  ja: {
    prefecture: "都道府県",
    state: "州",
    province: "省・州",
    region: "地域",
    county: "県・市",
    country: "構成国",
    community: "自治州",
  },
  en: {
    prefecture: "Prefecture",
    state: "State",
    province: "Province",
    region: "Region",
    county: "County / city",
    country: "Nation",
    community: "Autonomous community",
  },
};

/** Where a country's own word fits better than its type's generic one. */
export const SUBDIVISION_LABEL_OVERRIDES: Localized<Readonly<Record<string, string>>> = {
  ja: { KR: "市・道", CN: "省・自治区・直轄市", US: "州・特別区" },
  en: { KR: "Province / city", CN: "Province / municipality", US: "State" },
};

/** The field's label before a country is chosen. */
export const SUBDIVISION_LABEL_GENERIC: Localized<string> = {
  ja: "都道府県・州など",
  en: "State / province",
};

export function subdivisionFieldLabel(country: string, locale: Locale): string {
  if (country === "" || subdivisionsOf(country).length === 0) {
    return SUBDIVISION_LABEL_GENERIC[locale];
  }
  return (
    SUBDIVISION_LABEL_OVERRIDES[locale][country] ??
    SUBDIVISION_TYPE_LABELS[locale][subdivisionTypeOf(country)]
  );
}

export type SubdivisionNames =
  | { status: "none" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; names: ReadonlyMap<string, string>; options: readonly string[] };

const collators = new Map<string, Intl.Collator>();
function collator(locale: Locale): Intl.Collator {
  let found = collators.get(locale);
  if (!found) {
    found = new Intl.Collator(locale);
    collators.set(locale, found);
  }
  return found;
}

/**
 * Option order: Japan's prefectures by code (the customary north-to-south order); every other country
 * by name in the display language.
 */
export function orderSubdivisions(
  country: string,
  names: ReadonlyMap<string, string>,
  locale: Locale,
): string[] {
  const codes = [...subdivisionsOf(country)];
  if (subdivisionTypeOf(country) === "prefecture") return codes;
  const compare = collator(locale);
  return codes.sort((a, b) => compare.compare(names.get(a) ?? a, names.get(b) ?? b));
}

/**
 * A country's subdivision names in the display language. `none` when the country has no subdivision
 * data (or none is chosen); `error` if the names could not be loaded (choosing the country again retries).
 */
export function useSubdivisionNames(country: string, locale: Locale): SubdivisionNames {
  const hasData = country !== "" && subdivisionsOf(country).length > 0;
  const [state, setState] = useState<{ key: string; value: SubdivisionNames }>({
    key: "",
    value: { status: "none" },
  });
  const key = `${country}|${locale}`;
  useEffect(() => {
    if (!hasData) return;
    let cancelled = false;
    subdivisionNames(country, locale).then(
      (names) => {
        if (cancelled) return;
        setState({
          key,
          value: { status: "ready", names, options: orderSubdivisions(country, names, locale) },
        });
      },
      () => {
        if (!cancelled) setState({ key, value: { status: "error" } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [country, locale, key, hasData]);
  if (!hasData) return { status: "none" };
  return state.key === key ? state.value : { status: "loading" };
}
