import type { Localized } from "../../i18n/locale";

/** The landing online-count line (PRESENCE-02), in every display language. */
export interface OnlineCopy {
  /** The count, already formatted for the locale. */
  readonly online: (count: string) => string;
  /** What the number means (plan §6.1). */
  readonly note: string;
}

export const ONLINE_COPY_I18N: Localized<OnlineCopy> = {
  ja: { online: (n) => `${n}人がオンライン`, note: "接続中の匿名セッション数" },
  en: { online: (n) => `${n} online`, note: "anonymous sessions connected now" },
  ko: { online: (n) => `${n}명 접속 중`, note: "현재 연결된 익명 세션 수" },
  "zh-Hans": { online: (n) => `${n}人在线`, note: "当前连接的匿名会话数" },
  "zh-Hant": { online: (n) => `${n}人在線`, note: "目前連線的匿名工作階段數" },
};
