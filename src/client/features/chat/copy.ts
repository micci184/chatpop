import { documentTitle } from "../../../config/branding";
import type { Localized } from "../../i18n/locale";

/** Document title while chatting (WCAG 2.4.2); the partner is anonymous, so it never changes. */
export const CHAT_DOCUMENT_TITLE = documentTitle("チャット中");

export const CHAT_DOCUMENT_TITLE_I18N: Localized<string> = {
  ja: CHAT_DOCUMENT_TITLE,
  en: documentTitle("Chatting"),
  ko: documentTitle("채팅 중"),
  "zh-Hans": documentTitle("聊天中"),
  "zh-Hant": documentTitle("聊天中"),
  es: documentTitle("Chateando"),
  fr: documentTitle("Discussion"),
  th: documentTitle("กำลังแชต"),
};
