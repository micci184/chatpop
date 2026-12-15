import type { Localized } from "../../i18n/locale";

/**
 * The few POP Passport words shown outside the Passport pages (PASS-04): the top page's link and the chat's
 * new-stamp notice. Kept apart from `PASSPORT_COPY` so the chat's bundle does not carry the pages' copy.
 */
export interface PassportChatCopy {
  /** The product name, as the top page's link text. */
  entry: string;
  /** The line under the top page's entry. */
  entryTagline: string;
  /** The top page's collected count, as read by screen readers. */
  entryCount: (count: number) => string;
  toastLabel: string;
  /** The notice as read by screen readers. */
  toast: (country: string) => string;
}

export const PASSPORT_CHAT_COPY: Localized<PassportChatCopy> = {
  ja: {
    entry: "POP Passport",
    entryTagline: "世界中の人と話して、世界を集めよう。",
    entryCount: (count) => `${count} の国・地域を集めました`,
    toastLabel: "新しいスタンプ",
    toast: (country) => `新しいスタンプ：${country}`,
  },
  en: {
    entry: "POP Passport",
    entryTagline: "Talk with the world. Collect the world.",
    entryCount: (count) => `${count} collected`,
    toastLabel: "New stamp",
    toast: (country) => `New stamp: ${country}`,
  },
  ko: {
    entry: "POP Passport",
    entryTagline: "세계 사람들과 이야기하고, 세계를 모으자.",
    entryCount: (count) => `${count}개 수집`,
    toastLabel: "새 스탬프",
    toast: (country) => `새 스탬프: ${country}`,
  },
  "zh-Hans": {
    entry: "POP Passport",
    entryTagline: "和世界各地的人聊天，把世界收集起来。",
    entryCount: (count) => `已收集 ${count} 个`,
    toastLabel: "新印章",
    toast: (country) => `新印章：${country}`,
  },
  "zh-Hant": {
    entry: "POP Passport",
    entryTagline: "和世界各地的人聊天，把世界收集起來。",
    entryCount: (count) => `已收集 ${count} 個`,
    toastLabel: "新印章",
    toast: (country) => `新印章：${country}`,
  },
  es: {
    entry: "POP Passport",
    entryTagline: "Habla con el mundo. Colecciona el mundo.",
    entryCount: (count) => `${count} conseguidos`,
    toastLabel: "Sello nuevo",
    toast: (country) => `Sello nuevo: ${country}`,
  },
  fr: {
    entry: "POP Passport",
    entryTagline: "Parlez au monde. Collectionnez le monde.",
    entryCount: (count) => `${count} collectés`,
    toastLabel: "Nouveau tampon",
    toast: (country) => `Nouveau tampon : ${country}`,
  },
  th: {
    entry: "POP Passport",
    entryTagline: "คุยกับคนทั่วโลก สะสมทั้งโลก",
    entryCount: (count) => `สะสมแล้ว ${count}`,
    toastLabel: "แสตมป์ใหม่",
    toast: (country) => `แสตมป์ใหม่: ${country}`,
  },
};
