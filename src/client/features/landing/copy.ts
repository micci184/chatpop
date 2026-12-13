import type { Localized } from "../../i18n/locale";

/**
 * Top-screen wording, in every display language.
 *
 * PROVISIONAL: the Terms / Privacy texts are drafts (features/legal, I-31) and the age policy is an
 * open operator decision (docs/legal-review.md). When the age policy is decided, the consent wording
 * and the age groups may need to change with it. The usage rules themselves are shown where they
 * matter, at the top of every conversation (features/chat/MessageList.tsx, CHAT_SAFETY_NOTE), and in
 * the Terms.
 */
export interface LandingCopy {
  readonly consent: string;
  readonly cta: string;
  readonly profileLegend: string;
  readonly nickname: string;
  readonly nicknamePlaceholder: string;
  readonly nicknameInvalid: string;
  readonly ageGroup: string;
  readonly region: string;
  readonly unset: string;
  /** The subdivision field's placeholder when it cannot be used yet (GEO-02). */
  readonly subdivisionNeedsCountry: string;
  readonly subdivisionNotAvailable: string;
  readonly subdivisionLoading: string;
  readonly subdivisionLoadFailed: string;
  readonly displayLanguage: string;
  readonly terms: string;
  readonly privacy: string;
  readonly contact: string;
  readonly siteInfo: string;
}

export const LANDING_COPY_I18N: Localized<LandingCopy> = {
  ja: {
    // Starting is the consent (no checkbox, as in comparable services); the footer links both pages.
    consent: "はじめると、利用規約とプライバシーポリシーに同意したものとみなします。",
    cta: "はじめる",
    profileLegend: "相手に表示するプロフィール（すべて任意）",
    nickname: "ニックネーム",
    nicknamePlaceholder: "未入力なら「匿名」",
    nicknameInvalid:
      "16文字以内で、空白だけにせず、改行や制御文字などの使えない文字を含めないでください。",
    ageGroup: "年代",
    region: "国・地域",
    unset: "選ばない",
    subdivisionNeedsCountry: "先に国・地域を選択",
    subdivisionNotAvailable: "選択肢なし",
    subdivisionLoading: "読み込み中…",
    subdivisionLoadFailed: "読み込めませんでした",
    displayLanguage: "表示言語",
    terms: "利用規約",
    privacy: "プライバシーポリシー",
    contact: "お問い合わせ",
    siteInfo: "サイト情報",
  },
  en: {
    consent: "By starting, you agree to the Terms of Use and the Privacy Policy.",
    cta: "Start",
    profileLegend: "Shown to your partner (all optional)",
    nickname: "Nickname",
    nicknamePlaceholder: "“Anonymous” if left empty",
    nicknameInvalid:
      "Use up to 16 characters, not only spaces, and no control or other unsupported characters.",
    ageGroup: "Age",
    region: "Country / region",
    unset: "Not set",
    subdivisionNeedsCountry: "Choose a country first",
    subdivisionNotAvailable: "None available",
    subdivisionLoading: "Loading…",
    subdivisionLoadFailed: "Couldn't load",
    displayLanguage: "Display language",
    terms: "Terms of Use",
    privacy: "Privacy Policy",
    contact: "Contact",
    siteInfo: "Site information",
  },
};

/** The Japanese copy (the default language); kept for tests and server-free previews. */
export const LANDING_COPY = LANDING_COPY_I18N.ja;
