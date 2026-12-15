import type { Localized } from "../../i18n/locale";

/**
 * The few POP Passport words shown outside the Passport pages (PASS-04): the top page's link and the chat's
 * new-stamp notice. Kept apart from `PASSPORT_COPY` so the chat's bundle does not carry the pages' copy.
 */
export interface PassportChatCopy {
  /** The product name, as the top page's link text. */
  entry: string;
  toastLabel: string;
  /** The notice as read by screen readers. */
  toast: (country: string) => string;
}

export const PASSPORT_CHAT_COPY: Localized<PassportChatCopy> = {
  ja: {
    entry: "POP Passport",
    toastLabel: "新しいスタンプ",
    toast: (country) => `新しいスタンプ：${country}`,
  },
  en: {
    entry: "POP Passport",
    toastLabel: "New stamp",
    toast: (country) => `New stamp: ${country}`,
  },
  ko: {
    entry: "POP Passport",
    toastLabel: "새 스탬프",
    toast: (country) => `새 스탬프: ${country}`,
  },
  "zh-Hans": {
    entry: "POP Passport",
    toastLabel: "新印章",
    toast: (country) => `新印章：${country}`,
  },
  "zh-Hant": {
    entry: "POP Passport",
    toastLabel: "新印章",
    toast: (country) => `新印章：${country}`,
  },
  es: {
    entry: "POP Passport",
    toastLabel: "Sello nuevo",
    toast: (country) => `Sello nuevo: ${country}`,
  },
  fr: {
    entry: "POP Passport",
    toastLabel: "Nouveau tampon",
    toast: (country) => `Nouveau tampon : ${country}`,
  },
  th: { entry: "POP Passport", toastLabel: "แสตมป์ใหม่", toast: (country) => `แสตมป์ใหม่: ${country}` },
};
