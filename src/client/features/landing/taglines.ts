import { BRANDING } from "../../../config/branding";
import type { Localized } from "../../i18n/locale";

/** The landing tagline in each display language (BRANDING, docs/customization.md). */
export const TAGLINES: Localized<string> = {
  ja: BRANDING.taglineJa,
  en: BRANDING.tagline,
  ko: BRANDING.taglineKo,
  "zh-Hans": BRANDING.taglineZhHans,
  "zh-Hant": BRANDING.taglineZhHant,
  es: BRANDING.taglineEs,
  fr: BRANDING.taglineFr,
  th: BRANDING.taglineTh,
};
