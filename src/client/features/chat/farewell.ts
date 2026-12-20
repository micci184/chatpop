import type { Localized } from "../../i18n/locale";

/**
 * The end-chat dialog's choices and the canned goodbye (FAREWELL-01). The goodbye is sent as an ordinary
 * `chat.send` in the sender's display language, so it follows the same text rules as typed messages; it is the
 * only text a partner's end screen may show after the chat (`useChatFlow` "partingWords").
 */
export interface FarewellCopy {
  /** The safe choice: close the dialog and stay. */
  cancel: string;
  /** Sends `farewell` as an ordinary message, then leaves. */
  leaveWithGoodbye: string;
  leaveQuietly: string;
  farewell: string;
  farewellPreview: (farewell: string) => string;
}

export const FAREWELL_COPY: Localized<FarewellCopy> = {
  ja: {
    cancel: "会話を続ける",
    leaveWithGoodbye: "あいさつして終了",
    leaveQuietly: "あいさつせずに終了",
    farewell: "話してくれてありがとう！またね",
    farewellPreview: (farewell) =>
      `「あいさつして終了」では、相手に「${farewell}」と送ってから終了します。`,
  },
  en: {
    cancel: "Keep chatting",
    leaveWithGoodbye: "Say goodbye and leave",
    leaveQuietly: "Leave without a message",
    farewell: "Thanks for the chat! Bye",
    farewellPreview: (farewell) =>
      `“Say goodbye and leave” sends “${farewell}” before the chat ends.`,
  },
  ko: {
    cancel: "대화 계속하기",
    leaveWithGoodbye: "인사하고 종료",
    leaveQuietly: "인사 없이 종료",
    farewell: "대화해 줘서 고마워요! 안녕",
    farewellPreview: (farewell) =>
      `"인사하고 종료"를 누르면 상대에게 "${farewell}"라고 보낸 뒤 종료해요.`,
  },
  "zh-Hans": {
    cancel: "继续聊天",
    leaveWithGoodbye: "打个招呼再结束",
    leaveQuietly: "不留言直接结束",
    farewell: "谢谢你陪我聊天！再见",
    farewellPreview: (farewell) => `选择“打个招呼再结束”，会先给对方发送“${farewell}”，然后结束。`,
  },
  "zh-Hant": {
    cancel: "繼續聊天",
    leaveWithGoodbye: "打個招呼再結束",
    leaveQuietly: "不留言直接結束",
    farewell: "謝謝你陪我聊天！再見",
    farewellPreview: (farewell) =>
      `選擇「打個招呼再結束」，會先傳送「${farewell}」給對方，然後結束。`,
  },
  es: {
    cancel: "Seguir chateando",
    leaveWithGoodbye: "Despedirme y salir",
    leaveQuietly: "Salir sin mensaje",
    farewell: "¡Gracias por la charla! Adiós",
    farewellPreview: (farewell) =>
      `«Despedirme y salir» envía «${farewell}» antes de terminar el chat.`,
  },
  fr: {
    cancel: "Continuer à discuter",
    leaveWithGoodbye: "Dire au revoir et partir",
    leaveQuietly: "Partir sans message",
    farewell: "Merci pour la discussion ! Au revoir",
    farewellPreview: (farewell) =>
      `« Dire au revoir et partir » envoie « ${farewell} » avant de terminer la discussion.`,
  },
  th: {
    cancel: "คุยต่อ",
    leaveWithGoodbye: "บอกลาแล้วจบ",
    leaveQuietly: "จบโดยไม่ส่งข้อความ",
    farewell: "ขอบคุณที่คุยกันนะ! บ๊ายบาย",
    farewellPreview: (farewell) => `“บอกลาแล้วจบ” จะส่ง “${farewell}” ให้คู่สนทนาก่อนจบการสนทนา`,
  },
};
