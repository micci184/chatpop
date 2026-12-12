import {
  AGE_GROUPS,
  type AgeGroup,
  type Profile,
  REGIONS,
  type Region,
} from "../../../shared/schemas";
import type { Locale, Localized } from "../../i18n/locale";

export const AGE_LABELS: Localized<Record<AgeGroup, string>> = {
  ja: { "20s": "20代", "30s": "30代", "40s": "40代", "50plus": "50代以上" },
  en: { "20s": "20s", "30s": "30s", "40s": "40s", "50plus": "50+" },
};

export const OTHER_REGION: Localized<string> = { ja: "その他", en: "Other" };

export function ageGroupLabel(group: AgeGroup, locale: Locale): string {
  return AGE_LABELS[locale][group];
}

/** Country / region name in the display language (`Intl.DisplayNames`), falling back to the code. */
export function regionLabel(region: Region, locale: Locale): string {
  if (region === "other") return OTHER_REGION[locale];
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(region) ?? region;
  } catch {
    return region;
  }
}

export const AGE_GROUP_OPTIONS = AGE_GROUPS;

const regionOptionsCache = new Map<Locale, readonly Region[]>();

/**
 * Every country / region, ordered by its name in the display language, with "Other" last. About 250
 * options in a native `<select>`, which keyboards and screen readers search by typing.
 */
export function regionOptions(locale: Locale): readonly Region[] {
  const cached = regionOptionsCache.get(locale);
  if (cached) return cached;
  const compare = new Intl.Collator(locale);
  const countries = REGIONS.filter((code) => code !== "other");
  const labels = new Map(countries.map((code) => [code, regionLabel(code, locale)]));
  const options: readonly Region[] = [
    ...countries.sort((a, b) => compare.compare(labels.get(a) ?? a, labels.get(b) ?? b)),
    "other",
  ];
  regionOptionsCache.set(locale, options);
  return options;
}

/**
 * The partner's profile as one short line ("20代・日本・沖縄県", "30s · United States · California"), or
 * null when nothing was shared. `subdivisionName` is the subdivision's name in the display language, once
 * loaded; until then the line shows the country alone.
 */
export function profileSummary(
  profile: Profile,
  locale: Locale,
  subdivisionName?: string | undefined,
): string | null {
  const parts = [
    profile.ageGroup && ageGroupLabel(profile.ageGroup, locale),
    profile.region && regionLabel(profile.region, locale),
    profile.region && profile.subdivision && subdivisionName,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(locale === "ja" ? "・" : " · ") : null;
}
