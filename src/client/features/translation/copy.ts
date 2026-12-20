import type { Localized } from "../../i18n/locale";

/** Translation of received messages (TRANS-02): settings, the chat menu switch and the per-message marks. */
export interface TranslationCopy {
  /** The top page's settings row and the dialog title. */
  title: string;
  state: (allow: boolean, receive: boolean) => string;
  description: string;
  allowLabel: string;
  allowHint: string;
  receiveLabel: string;
  /** `language` is the reader's display language, named in that language. */
  receiveHint: (language: string) => string;
  close: string;
  /** Chat menu switch. */
  menuReceive: string;
  on: string;
  off: string;
  partnerNotAllowed: string;
  /** Under a translated message. */
  marker: string;
  originalMarker: string;
  showOriginal: string;
  showTranslation: string;
  translating: string;
  failed: string;
}

export const TRANSLATION_COPY: Localized<TranslationCopy> = {
  ja: {
    title: "翻訳",
    state: (allow, receive) =>
      allow && receive
        ? "受け取ったメッセージを翻訳・自分のメッセージの翻訳を許可"
        : receive
          ? "受け取ったメッセージを翻訳"
          : allow
            ? "自分のメッセージの翻訳を許可"
            : "オフ",
    description: "機械翻訳は、あなたと相手がそれぞれオンにしたときだけ使われます。",
    allowLabel: "自分のメッセージの翻訳を許可",
    allowHint:
      "相手が翻訳をオンにしていると、あなたのメッセージが相手の言語に機械翻訳されます。次のチャットから反映されます。",
    receiveLabel: "受け取ったメッセージを翻訳",
    receiveHint: (language) =>
      `相手が許可しているとき、${language}に機械翻訳して表示します。原文はいつでも見られます。ブラウザの中で翻訳できないときは、本文を Cloudflare に送って翻訳します（保存されません）。`,
    close: "閉じる",
    menuReceive: "メッセージを翻訳",
    on: "オン",
    off: "オフ",
    partnerNotAllowed: "相手は翻訳を許可していません",
    marker: "機械翻訳",
    originalMarker: "原文",
    showOriginal: "原文を表示",
    showTranslation: "翻訳を表示",
    translating: "翻訳中…",
    failed: "翻訳できませんでした。原文を表示しています。",
  },
  en: {
    title: "Translation",
    state: (allow, receive) =>
      allow && receive
        ? "Translating received messages · Yours may be translated"
        : receive
          ? "Translating received messages"
          : allow
            ? "Your messages may be translated"
            : "Off",
    description: "Machine translation is used only when both people in a chat turn it on.",
    allowLabel: "Let my messages be translated",
    allowHint:
      "If your partner turns translation on, your messages are machine-translated into their language. Applies from your next chat.",
    receiveLabel: "Translate messages I receive",
    receiveHint: (language) =>
      `When your partner allows it, their messages are machine-translated into ${language}. The original is always one tap away. If your browser can’t translate on the device, the text is sent to Cloudflare to translate (never stored).`,
    close: "Close",
    menuReceive: "Translate messages",
    on: "On",
    off: "Off",
    partnerNotAllowed: "Your partner hasn’t allowed translation",
    marker: "Machine translated",
    originalMarker: "Original",
    showOriginal: "Show original",
    showTranslation: "Show translation",
    translating: "Translating…",
    failed: "Couldn’t translate. Showing the original.",
  },
  ko: {
    title: "번역",
    state: (allow, receive) =>
      allow && receive
        ? "받은 메시지 번역 · 내 메시지 번역 허용"
        : receive
          ? "받은 메시지 번역"
          : allow
            ? "내 메시지 번역 허용"
            : "끄기",
    description: "기계 번역은 대화하는 두 사람이 각각 켰을 때만 사용돼요.",
    allowLabel: "내 메시지 번역 허용",
    allowHint:
      "상대가 번역을 켜면 내 메시지가 상대의 언어로 기계 번역돼요. 다음 채팅부터 적용돼요.",
    receiveLabel: "받은 메시지 번역",
    receiveHint: (language) =>
      `상대가 허용하면 메시지를 ${language}(으)로 기계 번역해 보여 줘요. 원문은 언제든 볼 수 있어요. 브라우저에서 번역할 수 없으면 본문을 Cloudflare로 보내 번역해요(저장되지 않아요).`,
    close: "닫기",
    menuReceive: "메시지 번역",
    on: "켜짐",
    off: "꺼짐",
    partnerNotAllowed: "상대가 번역을 허용하지 않았어요",
    marker: "기계 번역",
    originalMarker: "원문",
    showOriginal: "원문 보기",
    showTranslation: "번역 보기",
    translating: "번역 중…",
    failed: "번역하지 못했어요. 원문을 보여 줘요.",
  },
  "zh-Hans": {
    title: "翻译",
    state: (allow, receive) =>
      allow && receive
        ? "翻译收到的消息 · 允许翻译我的消息"
        : receive
          ? "翻译收到的消息"
          : allow
            ? "允许翻译我的消息"
            : "关闭",
    description: "只有聊天的两个人都各自开启时，才会使用机器翻译。",
    allowLabel: "允许翻译我的消息",
    allowHint: "如果对方开启了翻译，你的消息会被机器翻译成对方的语言。从下一次聊天开始生效。",
    receiveLabel: "翻译收到的消息",
    receiveHint: (language) =>
      `对方允许时，消息会被机器翻译成${language}显示。随时可以查看原文。如果浏览器无法在设备上翻译，正文会发送到 Cloudflare 翻译（不会保存）。`,
    close: "关闭",
    menuReceive: "翻译消息",
    on: "开",
    off: "关",
    partnerNotAllowed: "对方没有允许翻译",
    marker: "机器翻译",
    originalMarker: "原文",
    showOriginal: "显示原文",
    showTranslation: "显示译文",
    translating: "正在翻译…",
    failed: "无法翻译，正在显示原文。",
  },
  "zh-Hant": {
    title: "翻譯",
    state: (allow, receive) =>
      allow && receive
        ? "翻譯收到的訊息 · 允許翻譯我的訊息"
        : receive
          ? "翻譯收到的訊息"
          : allow
            ? "允許翻譯我的訊息"
            : "關閉",
    description: "只有聊天的兩個人都各自開啟時，才會使用機器翻譯。",
    allowLabel: "允許翻譯我的訊息",
    allowHint: "如果對方開啟了翻譯，你的訊息會被機器翻譯成對方的語言。從下一次聊天開始生效。",
    receiveLabel: "翻譯收到的訊息",
    receiveHint: (language) =>
      `對方允許時，訊息會被機器翻譯成${language}顯示。隨時可以查看原文。如果瀏覽器無法在裝置上翻譯，內文會傳送到 Cloudflare 翻譯（不會儲存），結果可能是簡體中文。`,
    close: "關閉",
    menuReceive: "翻譯訊息",
    on: "開",
    off: "關",
    partnerNotAllowed: "對方沒有允許翻譯",
    marker: "機器翻譯",
    originalMarker: "原文",
    showOriginal: "顯示原文",
    showTranslation: "顯示譯文",
    translating: "正在翻譯…",
    failed: "無法翻譯，正在顯示原文。",
  },
  es: {
    title: "Traducción",
    state: (allow, receive) =>
      allow && receive
        ? "Traduce los mensajes recibidos · Los tuyos se pueden traducir"
        : receive
          ? "Traduce los mensajes recibidos"
          : allow
            ? "Tus mensajes se pueden traducir"
            : "Desactivada",
    description:
      "La traducción automática solo se usa cuando las dos personas del chat la activan.",
    allowLabel: "Permitir que se traduzcan mis mensajes",
    allowHint:
      "Si la otra persona activa la traducción, tus mensajes se traducen automáticamente a su idioma. Se aplica desde tu próximo chat.",
    receiveLabel: "Traducir los mensajes que recibo",
    receiveHint: (language) =>
      `Cuando la otra persona lo permite, sus mensajes se traducen automáticamente al ${language}. Siempre puedes ver el original. Si tu navegador no puede traducir en el dispositivo, el texto se envía a Cloudflare para traducirlo (nunca se guarda).`,
    close: "Cerrar",
    menuReceive: "Traducir mensajes",
    on: "Sí",
    off: "No",
    partnerNotAllowed: "La otra persona no ha permitido la traducción",
    marker: "Traducción automática",
    originalMarker: "Original",
    showOriginal: "Ver original",
    showTranslation: "Ver traducción",
    translating: "Traduciendo…",
    failed: "No se pudo traducir. Se muestra el original.",
  },
  fr: {
    title: "Traduction",
    state: (allow, receive) =>
      allow && receive
        ? "Traduit les messages reçus · Les vôtres peuvent être traduits"
        : receive
          ? "Traduit les messages reçus"
          : allow
            ? "Vos messages peuvent être traduits"
            : "Désactivée",
    description:
      "La traduction automatique n’est utilisée que si les deux personnes de la discussion l’activent.",
    allowLabel: "Autoriser la traduction de mes messages",
    allowHint:
      "Si l’autre personne active la traduction, vos messages sont traduits automatiquement dans sa langue. S’applique à partir de votre prochaine discussion.",
    receiveLabel: "Traduire les messages reçus",
    receiveHint: (language) =>
      `Quand l’autre personne l’autorise, ses messages sont traduits automatiquement en ${language}. L’original reste toujours accessible. Si votre navigateur ne peut pas traduire sur l’appareil, le texte est envoyé à Cloudflare pour être traduit (jamais conservé).`,
    close: "Fermer",
    menuReceive: "Traduire les messages",
    on: "Oui",
    off: "Non",
    partnerNotAllowed: "L’autre personne n’a pas autorisé la traduction",
    marker: "Traduction automatique",
    originalMarker: "Original",
    showOriginal: "Voir l’original",
    showTranslation: "Voir la traduction",
    translating: "Traduction…",
    failed: "Traduction impossible. L’original est affiché.",
  },
  th: {
    title: "การแปล",
    state: (allow, receive) =>
      allow && receive
        ? "แปลข้อความที่ได้รับ · อนุญาตให้แปลข้อความของคุณ"
        : receive
          ? "แปลข้อความที่ได้รับ"
          : allow
            ? "อนุญาตให้แปลข้อความของคุณ"
            : "ปิด",
    description: "การแปลด้วยเครื่องจะใช้เฉพาะเมื่อทั้งสองคนในแชตเปิดใช้เอง",
    allowLabel: "อนุญาตให้แปลข้อความของฉัน",
    allowHint: "ถ้าคู่สนทนาเปิดการแปล ข้อความของคุณจะถูกแปลด้วยเครื่องเป็นภาษาของเขา มีผลตั้งแต่แชตถัดไป",
    receiveLabel: "แปลข้อความที่ได้รับ",
    receiveHint: (language) =>
      `เมื่อคู่สนทนาอนุญาต ข้อความจะถูกแปลด้วยเครื่องเป็น${language} ดูต้นฉบับได้ทุกเมื่อ ถ้าเบราว์เซอร์แปลในเครื่องไม่ได้ ข้อความจะถูกส่งไปแปลที่ Cloudflare (ไม่มีการเก็บ)`,
    close: "ปิด",
    menuReceive: "แปลข้อความ",
    on: "เปิด",
    off: "ปิด",
    partnerNotAllowed: "คู่สนทนาไม่ได้อนุญาตให้แปล",
    marker: "แปลด้วยเครื่อง",
    originalMarker: "ต้นฉบับ",
    showOriginal: "ดูต้นฉบับ",
    showTranslation: "ดูคำแปล",
    translating: "กำลังแปล…",
    failed: "แปลไม่ได้ กำลังแสดงต้นฉบับ",
  },
};
