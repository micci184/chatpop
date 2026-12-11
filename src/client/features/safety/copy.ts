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
  disclosureTitle: "送信される内容",
  disclosure: [
    "このブラウザから送信されるのは、選んだ理由と、どの会話についての通報かを示す情報です。",
    "通報したことが相手に伝わることはありません。",
    "通報の取り扱いと保存については、プライバシーポリシーで定めます（準備中）。",
  ],
  cancel: "キャンセル",
  submit: "通報する",
} as const;

export const BLOCK_COPY = {
  title: "この相手をブロックしますか？",
  points: [
    "このあと、この相手とはマッチしなくなります。",
    "ブロックは、いまの匿名セッションのあいだだけ有効です。セッションが切れたり、ブラウザのデータを消したりすると解除されます。",
    "ブロックしたことは相手に伝わりません。相手には「会話が終了した」とだけ表示されます。",
  ],
  /** Extra point while the chat is still running: blocking also ends it (protocol §5). */
  endsChat: "いまの会話も終了します。",
  cancel: "キャンセル",
  confirm: "ブロックする",
} as const;
