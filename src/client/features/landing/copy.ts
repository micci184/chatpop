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
    "出会い・交際を目的とした利用は禁止です。",
    "嫌がらせ・勧誘はやめましょう。",
  ],
  // Starting is the consent (no checkbox, as in comparable services); the footer links both pages.
  consent: "はじめると、利用規約・プライバシーポリシーと上の注意に同意したものとみなします。",
  cta: "はじめる",
  /** True for this service: anonymous (no account), free, nonprofit without ads. */
  facts: "登録不要・無料・広告なし",
} as const;
