import { LIMITS } from "../../../config/limits";
import { ReportReasonSchema } from "../../../shared/schemas";
import type { ReportReason } from "../../../shared/types";

/**
 * User-facing text for the block and report flows. What a report stores and for how long is fixed by
 * I-21 (docs/architecture.md "Blocks and reports"); the privacy policy (I-31) may still change it, so
 * keep this text in step with that section and with `LIMITS.reportTtlMs`.
 */

/** Report retention in whole days, from `LIMITS.reportTtlMs`, so the text cannot drift from the server. */
export const REPORT_RETENTION_DAYS = Math.round(LIMITS.reportTtlMs / (24 * 60 * 60_000));

/** Report reasons in protocol order (`ReportReasonSchema`), so a new enum value fails typecheck here. */
export const REPORT_REASONS: readonly ReportReason[] = ReportReasonSchema.options;

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  spam: "スパム・宣伝",
  harassment: "嫌がらせ・攻撃的な発言",
  sexual_content: "性的な内容",
  hate_speech: "差別的な発言",
  child_safety: "子どもの安全にかかわる内容",
  dangerous_or_illegal: "危険な行為・違法な内容",
  other: "その他",
};

export const REPORT_COPY = {
  title: "この相手を通報しますか？",
  description: "あてはまる理由をひとつ選んでください。",
  legend: "通報の理由",
  required: "通報の理由をひとつ選んでください。",
  disclosureTitle: "通報について",
  // Exactly what a report stores (docs/architecture.md "Blocks and reports"): neither more nor less.
  disclosure: [
    "選んだ理由、どの会話についての通報か、あなたと相手それぞれの匿名セッションの内部IDが運営に記録されます。会話の本文は記録されません。",
    `記録は${REPORT_RETENTION_DAYS}日後に自動で削除されます。取り扱いの詳細はプライバシーポリシーでお知らせします。`,
    "通報は運営が状況を把握するための参考にするもので、内容が事実かどうかを確かめるものではありません。個別の対応結果はお知らせしません。",
    "通報したことが相手に伝わることはありません。",
  ],
  cancel: "キャンセル",
  submit: "通報する",
} as const;

export const BLOCK_COPY = {
  title: "この相手をブロックしますか？",
  /** Plan §7.2: a block is limited to the anonymous session and can be evaded. */
  points: [
    "いまの匿名セッションのあいだ、この相手とはマッチしにくくなります。",
    "ブロックが有効なのは、いまの匿名セッションのあいだだけです。あなたのセッションが切れたり、ブラウザのデータを消したりすると解除されます。",
    "相手が新しいセッションではじめ直したり、ブラウザのデータを消したりすると、ブロックをすり抜けられます。完全に防げるわけではありません。",
  ],
  /** While the chat is running: blocking ends it, and the partner sees an ordinary end (protocol §5). */
  endsChat: "いまの会話は終了します。",
  notRevealedActive:
    "ブロックしたことは相手に伝わりません。相手には「相手が会話を終了しました」とだけ表示されます。",
  /** After the chat ended the partner receives nothing at all. */
  notRevealedEnded: "ブロックしたことは相手に伝わりません。",
  cancel: "キャンセル",
  confirm: "ブロックする",
} as const;

/** Progress / result lines for report and block, shared by the chat and end screens. */
export const SAFETY_STATUS_COPY = {
  reportSending: "通報を送信しています…",
  reportDone: "通報を受け付けました。ご協力ありがとうございます。",
  reportFailed: "通報を送信できませんでした。時間をおいてもう一度お試しください。",
  blockSending: "ブロックしています…",
  blockDone: "この相手をブロックしました。",
  blockFailed: "ブロックできませんでした。もう一度お試しください。",
} as const;
