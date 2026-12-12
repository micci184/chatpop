/**
 * Landing-page usage notice and consent wording.
 *
 * PROVISIONAL: the Terms / Privacy texts are drafts (features/legal, I-31) and the age policy is an
 * open operator decision (docs/legal-review.md). Keep this short and factual; when the age policy is
 * decided, the notice and consent wording may need to change with it.
 */
export const LANDING_COPY = {
  noticeTitle: "はじめる前に",
  notices: [
    "名前や連絡先は送らないでください。",
    "嫌がらせ・勧誘はやめましょう。",
    "会話はいつでも終了できます。",
  ],
  consentLabel: "利用規約・プライバシーポリシーと上の注意に同意します",
  consentRequiredHint: "はじめるには、同意のチェックが必要です。",
  cta: "はじめる",
} as const;
