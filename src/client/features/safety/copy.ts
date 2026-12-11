import { ReportReasonSchema } from "../../../shared/schemas";
import type { ReportReason } from "../../../shared/types";

/**
 * User-facing text for the block and report flows. Placeholder wording: what a report stores, who
 * reads it and for how long is decided by I-21 (handling) and I-31 (privacy policy). Do not state
 * retention periods here until those issues settle them.
 */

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
  // Do not understate: what the server keeps for a report (possibly including conversation text,
  // the one exception to "no bodies stored") is decided by I-21 / I-31.
  disclosure: [
    "選んだ理由と、どの会話についての通報かが運営に送られます。",
    "通報を受けて運営側で何を保存し、どれくらいの期間保管するかは現在検討中です。決まりしだい、プライバシーポリシーでお知らせします。",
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
  reportFailed: "通報を送信できませんでした。もう一度お試しください。",
  blockSending: "ブロックしています…",
  blockDone: "この相手をブロックしました。",
  blockFailed: "ブロックできませんでした。もう一度お試しください。",
} as const;
