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
  ko: { "20s": "20대", "30s": "30대", "40s": "40대", "50plus": "50대 이상" },
  "zh-Hans": { "20s": "20多岁", "30s": "30多岁", "40s": "40多岁", "50plus": "50岁以上" },
  "zh-Hant": { "20s": "20多歲", "30s": "30多歲", "40s": "40多歲", "50plus": "50歲以上" },
  es: { "20s": "20-29", "30s": "30-39", "40s": "40-49", "50plus": "50+" },
  fr: { "20s": "20-29 ans", "30s": "30-39 ans", "40s": "40-49 ans", "50plus": "50 ans et +" },
  th: { "20s": "อายุ 20+", "30s": "อายุ 30+", "40s": "อายุ 40+", "50plus": "อายุ 50 ขึ้นไป" },
};

export const OTHER_REGION: Localized<string> = {
  ja: "その他",
  en: "Other",
  ko: "기타",
  "zh-Hans": "其他",
  "zh-Hant": "其他",
  es: "Otro",
  fr: "Autre",
  th: "อื่น ๆ",
};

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
 * The place shown next to the partner's flag (UI-08): the subdivision's name once loaded, otherwise the
 * country name ("Other" for `other`); null when no region was shared.
 */
export function placeName(
  profile: Profile,
  locale: Locale,
  subdivisionName?: string | undefined,
): string | null {
  if (!profile.region) return null;
  return (profile.subdivision && subdivisionName) || regionLabel(profile.region, locale);
}
