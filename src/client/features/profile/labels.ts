import {
  AGE_GROUPS,
  type AgeGroup,
  CONVERSATION_LANGUAGES,
  type ConversationLanguage,
  type Profile,
  REGIONS,
  type Region,
} from "../../../shared/schemas";
import type { Locale, Localized } from "../../i18n/locale";

const AGE_LABELS: Localized<Record<AgeGroup, string>> = {
  ja: { "20s": "20代", "30s": "30代", "40s": "40代", "50plus": "50代以上" },
  en: { "20s": "20s", "30s": "30s", "40s": "40s", "50plus": "50+" },
};

const OTHER_REGION: Localized<string> = { ja: "その他", en: "Other" };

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

/** Language name in the display language (`Intl.DisplayNames`), falling back to the tag. */
export function languageLabel(language: ConversationLanguage, locale: Locale): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(language) ?? language;
  } catch {
    return language;
  }
}

export const AGE_GROUP_OPTIONS = AGE_GROUPS;
export const REGION_OPTIONS = REGIONS;
export const LANGUAGE_OPTIONS = CONVERSATION_LANGUAGES;

/** The partner's profile as one short line ("20代・日本・日本語"), or null when nothing was shared. */
export function profileSummary(profile: Profile, locale: Locale): string | null {
  const parts = [
    profile.ageGroup && ageGroupLabel(profile.ageGroup, locale),
    profile.region && regionLabel(profile.region, locale),
    profile.language && languageLabel(profile.language, locale),
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(locale === "ja" ? "・" : " · ") : null;
}
