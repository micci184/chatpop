import { LIMITS } from "../../../config/limits";
import { ReportReasonSchema } from "../../../shared/schemas";
import type { ReportReason } from "../../../shared/types";
import type { Localized } from "../../i18n/locale";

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

export const REPORT_REASON_LABELS_I18N: Localized<Record<ReportReason, string>> = {
  ja: REPORT_REASON_LABELS,
  en: {
    spam: "Spam or advertising",
    harassment: "Harassment or abusive language",
    sexual_content: "Sexual content",
    hate_speech: "Hate speech",
    child_safety: "Child safety concern",
    dangerous_or_illegal: "Dangerous or illegal content",
    other: "Other",
  },
  ko: {
    spam: "스팸·광고",
    harassment: "괴롭힘·공격적인 발언",
    sexual_content: "성적인 내용",
    hate_speech: "차별적인 발언",
    child_safety: "아동 안전과 관련된 내용",
    dangerous_or_illegal: "위험한 행위·불법적인 내용",
    other: "기타",
  },
  "zh-Hans": {
    spam: "垃圾信息或广告",
    harassment: "骚扰或攻击性言论",
    sexual_content: "色情内容",
    hate_speech: "歧视性言论",
    child_safety: "涉及儿童安全的内容",
    dangerous_or_illegal: "危险行为或违法内容",
    other: "其他",
  },
  "zh-Hant": {
    spam: "垃圾訊息或廣告",
    harassment: "騷擾或攻擊性言論",
    sexual_content: "色情內容",
    hate_speech: "歧視性言論",
    child_safety: "涉及兒童安全的內容",
    dangerous_or_illegal: "危險行為或違法內容",
    other: "其他",
  },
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

export interface ReportCopy {
  readonly title: string;
  readonly description: string;
  readonly legend: string;
  readonly required: string;
  readonly disclosureTitle: string;
  readonly disclosure: readonly string[];
  readonly cancel: string;
  readonly submit: string;
}

export const REPORT_COPY_I18N: Localized<ReportCopy> = {
  ja: REPORT_COPY,
  en: {
    title: "Report this person?",
    description: "Choose the one reason that fits best.",
    legend: "Reason for the report",
    required: "Please choose a reason for the report.",
    disclosureTitle: "About reports",
    disclosure: [
      "We record the reason you chose, which conversation the report is about, and the internal IDs of your and the other person's anonymous sessions. The conversation text is not recorded.",
      `The record is deleted automatically after ${REPORT_RETENTION_DAYS} days. The privacy policy explains how it is handled.`,
      "Reports help us understand what is happening; they do not establish whether something is true. We do not share the outcome of individual reports.",
      "The other person is never told that you reported them.",
    ],
    cancel: "Cancel",
    submit: "Report",
  },
  ko: {
    title: "이 상대를 신고할까요?",
    description: "해당하는 이유를 하나 선택해 주세요.",
    legend: "신고 이유",
    required: "신고 이유를 하나 선택해 주세요.",
    disclosureTitle: "신고에 대하여",
    disclosure: [
      "선택한 이유, 어느 대화에 대한 신고인지, 나와 상대 각각의 익명 세션 내부 ID가 운영자에게 기록됩니다. 대화 내용은 기록되지 않습니다.",
      `기록은 ${REPORT_RETENTION_DAYS}일 후 자동으로 삭제됩니다. 자세한 처리 방식은 개인정보 처리방침에서 안내합니다.`,
      "신고는 운영자가 상황을 파악하기 위한 참고 자료이며, 내용이 사실인지 확인하는 것은 아닙니다. 개별 처리 결과는 알려 드리지 않습니다.",
      "신고한 사실은 상대에게 전달되지 않습니다.",
    ],
    cancel: "취소",
    submit: "신고하기",
  },
  "zh-Hans": {
    title: "要举报此人吗？",
    description: "请选择一个符合的理由。",
    legend: "举报理由",
    required: "请选择一个举报理由。",
    disclosureTitle: "关于举报",
    disclosure: [
      "运营方会记录你选择的理由、举报针对的是哪段聊天，以及你和对方各自匿名会话的内部 ID。聊天内容不会被记录。",
      `记录会在 ${REPORT_RETENTION_DAYS} 天后自动删除。具体处理方式请参阅隐私政策。`,
      "举报仅供运营方了解情况参考，并不用于确认内容是否属实。个别举报的处理结果不会另行通知。",
      "对方不会得知你举报了他/她。",
    ],
    cancel: "取消",
    submit: "举报",
  },
  "zh-Hant": {
    title: "要檢舉此人嗎？",
    description: "請選擇一個符合的理由。",
    legend: "檢舉理由",
    required: "請選擇一個檢舉理由。",
    disclosureTitle: "關於檢舉",
    disclosure: [
      "營運方會記錄你選擇的理由、檢舉針對的是哪段聊天，以及你和對方各自匿名工作階段的內部 ID。聊天內容不會被記錄。",
      `記錄會在 ${REPORT_RETENTION_DAYS} 天後自動刪除。詳細處理方式請參閱隱私權政策。`,
      "檢舉僅供營運方了解情況參考，並不用於確認內容是否屬實。個別檢舉的處理結果不會另行通知。",
      "對方不會得知你檢舉了他／她。",
    ],
    cancel: "取消",
    submit: "檢舉",
  },
};

export interface BlockCopy {
  readonly title: string;
  readonly points: readonly string[];
  readonly endsChat: string;
  readonly notRevealedActive: string;
  readonly notRevealedEnded: string;
  readonly cancel: string;
  readonly confirm: string;
}

export const BLOCK_COPY_I18N: Localized<BlockCopy> = {
  ja: BLOCK_COPY,
  en: {
    title: "Block this person?",
    points: [
      "For the rest of your current anonymous session, you are less likely to be matched with this person.",
      "A block only lasts for your current anonymous session. It is lifted if your session expires or you clear your browser data.",
      "The other person can get around the block by starting a new session or clearing their browser data. It cannot be fully prevented.",
    ],
    endsChat: "This conversation will end.",
    notRevealedActive:
      "The other person is not told that you blocked them. They only see “The other person ended the chat.”",
    notRevealedEnded: "The other person is not told that you blocked them.",
    cancel: "Cancel",
    confirm: "Block",
  },
  ko: {
    title: "이 상대를 차단할까요?",
    points: [
      "현재 익명 세션 동안 이 상대와 매칭될 가능성이 낮아집니다.",
      "차단은 현재 익명 세션 동안에만 유효합니다. 세션이 만료되거나 브라우저 데이터를 삭제하면 해제됩니다.",
      "상대가 새 세션으로 다시 시작하거나 브라우저 데이터를 삭제하면 차단을 피할 수 있습니다. 완전히 막을 수는 없습니다.",
    ],
    endsChat: "지금 대화는 종료됩니다.",
    notRevealedActive:
      "차단한 사실은 상대에게 전달되지 않습니다. 상대에게는 ‘상대가 대화를 종료했습니다’라고만 표시됩니다.",
    notRevealedEnded: "차단한 사실은 상대에게 전달되지 않습니다.",
    cancel: "취소",
    confirm: "차단하기",
  },
  "zh-Hans": {
    title: "要屏蔽此人吗？",
    points: [
      "在当前匿名会话期间，你与此人匹配的可能性会降低。",
      "屏蔽仅在当前匿名会话期间有效。会话过期或清除浏览器数据后将被解除。",
      "对方可以通过开始新会话或清除浏览器数据来绕过屏蔽，无法完全阻止。",
    ],
    endsChat: "当前聊天将会结束。",
    notRevealedActive: "对方不会得知你屏蔽了他/她。对方只会看到“对方已结束聊天”。",
    notRevealedEnded: "对方不会得知你屏蔽了他/她。",
    cancel: "取消",
    confirm: "屏蔽",
  },
  "zh-Hant": {
    title: "要封鎖此人嗎？",
    points: [
      "在目前的匿名工作階段期間，你與此人配對的可能性會降低。",
      "封鎖僅在目前的匿名工作階段期間有效。工作階段過期或清除瀏覽器資料後將會解除。",
      "對方可以透過開始新的工作階段或清除瀏覽器資料來避開封鎖，無法完全防止。",
    ],
    endsChat: "目前的聊天將會結束。",
    notRevealedActive: "對方不會得知你封鎖了他／她。對方只會看到「對方已結束聊天」。",
    notRevealedEnded: "對方不會得知你封鎖了他／她。",
    cancel: "取消",
    confirm: "封鎖",
  },
};

export const SAFETY_STATUS_COPY_I18N: Localized<Record<keyof typeof SAFETY_STATUS_COPY, string>> = {
  ja: SAFETY_STATUS_COPY,
  en: {
    reportSending: "Sending your report…",
    reportDone: "Report received. Thank you for your help.",
    reportFailed: "Your report couldn't be sent. Please try again later.",
    blockSending: "Blocking…",
    blockDone: "You blocked this person.",
    blockFailed: "Couldn't block. Please try again.",
  },
  ko: {
    reportSending: "신고를 보내는 중…",
    reportDone: "신고가 접수되었습니다. 협조해 주셔서 감사합니다.",
    reportFailed: "신고를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.",
    blockSending: "차단하는 중…",
    blockDone: "이 상대를 차단했습니다.",
    blockFailed: "차단하지 못했습니다. 다시 시도해 주세요.",
  },
  "zh-Hans": {
    reportSending: "正在提交举报…",
    reportDone: "举报已受理。感谢你的协助。",
    reportFailed: "举报提交失败。请稍后再试。",
    blockSending: "正在屏蔽…",
    blockDone: "你已屏蔽此人。",
    blockFailed: "屏蔽失败。请再试一次。",
  },
  "zh-Hant": {
    reportSending: "正在送出檢舉…",
    reportDone: "已受理檢舉。感謝你的協助。",
    reportFailed: "檢舉送出失敗。請稍後再試。",
    blockSending: "正在封鎖…",
    blockDone: "你已封鎖此人。",
    blockFailed: "封鎖失敗。請再試一次。",
  },
};
