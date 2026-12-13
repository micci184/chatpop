import type { Localized } from "../../i18n/locale";

/**
 * The landing online-count line (PRESENCE-02), in every display language: the number (formatted for
 * the locale, shown first and bold) followed by `suffix`.
 */
export interface OnlineCopy {
  readonly suffix: string;
}

export const ONLINE_COPY_I18N: Localized<OnlineCopy> = {
  ja: { suffix: "人がオンライン" },
  en: { suffix: " online" },
  ko: { suffix: "명 접속 중" },
  "zh-Hans": { suffix: "人在线" },
  "zh-Hant": { suffix: "人在線" },
  es: { suffix: " en línea" },
  fr: { suffix: " en ligne" },
  th: { suffix: " คนออนไลน์" },
};
