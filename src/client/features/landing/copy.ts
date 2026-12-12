/**
 * Landing-page consent wording.
 *
 * PROVISIONAL: the Terms / Privacy texts are drafts (features/legal, I-31) and the age policy is an
 * open operator decision (docs/legal-review.md). When the age policy is decided, the consent wording
 * may need to change with it. The usage rules themselves are shown where they matter, at the top of
 * every conversation (features/chat/MessageList.tsx, CHAT_SAFETY_NOTE), and in the Terms.
 */
export const LANDING_COPY = {
  // Starting is the consent (no checkbox, as in comparable services); the footer links both pages.
  consent: "はじめると、利用規約とプライバシーポリシーに同意したものとみなします。",
  cta: "はじめる",
} as const;
