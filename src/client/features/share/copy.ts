import type { Localized } from "../../i18n/locale";

/** Sharing chatpop itself from the top page (SHARE-01). `name` is `BRANDING.name`. */
export interface ShareCopy {
  entry: (name: string) => string;
  entryText: string;
  title: (name: string) => string;
  description: string;
  /** Opens the system share sheet (Web Share). */
  share: string;
  postOnX: string;
  /** Read after the X link's name: it opens a new tab. */
  newTab: string;
  copyLink: string;
  linkCopied: string;
  copyFailed: string;
  shareFailed: string;
  close: string;
}

export const SHARE_COPY: Localized<ShareCopy> = {
  ja: {
    entry: (name) => `${name}をシェア`,
    entryText: "友だちにも教えよう。",
    title: (name) => `${name}をシェア`,
    description: "共有されるのはサービスのリンクだけです。あなたの情報やチャットは含まれません。",
    share: "共有する",
    postOnX: "X でポスト",
    newTab: "（新しいタブで開きます）",
    copyLink: "リンクをコピー",
    linkCopied: "リンクをコピーしました。",
    copyFailed: "コピーできませんでした。リンクを選んでコピーしてください。",
    shareFailed: "共有できませんでした。ほかの方法を選んでください。",
    close: "閉じる",
  },
  en: {
    entry: (name) => `Share ${name}`,
    entryText: "Tell your friends about it.",
    title: (name) => `Share ${name}`,
    description: "Only the link to the service is shared, never anything about you or your chats.",
    share: "Share",
    postOnX: "Post on X",
    newTab: " (opens in a new tab)",
    copyLink: "Copy link",
    linkCopied: "Link copied.",
    copyFailed: "Couldn’t copy. Select the link and copy it.",
    shareFailed: "Couldn’t share. Try another way.",
    close: "Close",
  },
  ko: {
    entry: (name) => `${name} 공유하기`,
    entryText: "친구에게도 알려 주세요.",
    title: (name) => `${name} 공유하기`,
    description: "서비스 링크만 공유돼요. 내 정보나 채팅은 포함되지 않아요.",
    share: "공유하기",
    postOnX: "X에 게시",
    newTab: " (새 탭에서 열림)",
    copyLink: "링크 복사",
    linkCopied: "링크를 복사했어요.",
    copyFailed: "복사하지 못했어요. 링크를 선택해 복사해 주세요.",
    shareFailed: "공유하지 못했어요. 다른 방법을 선택해 주세요.",
    close: "닫기",
  },
  "zh-Hans": {
    entry: (name) => `分享 ${name}`,
    entryText: "也告诉朋友吧。",
    title: (name) => `分享 ${name}`,
    description: "只会分享服务的链接，不包含你的信息或聊天内容。",
    share: "分享",
    postOnX: "发布到 X",
    newTab: "（在新标签页中打开）",
    copyLink: "复制链接",
    linkCopied: "已复制链接。",
    copyFailed: "无法复制。请选中链接后复制。",
    shareFailed: "无法分享。请换一种方式。",
    close: "关闭",
  },
  "zh-Hant": {
    entry: (name) => `分享 ${name}`,
    entryText: "也告訴朋友吧。",
    title: (name) => `分享 ${name}`,
    description: "只會分享服務的連結，不包含你的資訊或聊天內容。",
    share: "分享",
    postOnX: "發佈到 X",
    newTab: "（在新分頁中開啟）",
    copyLink: "複製連結",
    linkCopied: "已複製連結。",
    copyFailed: "無法複製。請選取連結後複製。",
    shareFailed: "無法分享。請換一種方式。",
    close: "關閉",
  },
  es: {
    entry: (name) => `Compartir ${name}`,
    entryText: "Cuéntaselo a tus amigos.",
    title: (name) => `Compartir ${name}`,
    description: "Solo se comparte el enlace del servicio, nunca nada sobre ti ni tus chats.",
    share: "Compartir",
    postOnX: "Publicar en X",
    newTab: " (se abre en una pestaña nueva)",
    copyLink: "Copiar enlace",
    linkCopied: "Enlace copiado.",
    copyFailed: "No se pudo copiar. Selecciona el enlace y cópialo.",
    shareFailed: "No se pudo compartir. Prueba de otra forma.",
    close: "Cerrar",
  },
  fr: {
    entry: (name) => `Partager ${name}`,
    entryText: "Parlez-en à vos amis.",
    title: (name) => `Partager ${name}`,
    description:
      "Seul le lien du service est partagé, jamais rien sur vous ni sur vos discussions.",
    share: "Partager",
    postOnX: "Publier sur X",
    newTab: " (s’ouvre dans un nouvel onglet)",
    copyLink: "Copier le lien",
    linkCopied: "Lien copié.",
    copyFailed: "Copie impossible. Sélectionnez le lien et copiez-le.",
    shareFailed: "Partage impossible. Essayez autrement.",
    close: "Fermer",
  },
  th: {
    entry: (name) => `แชร์ ${name}`,
    entryText: "บอกเพื่อน ๆ ด้วยนะ",
    title: (name) => `แชร์ ${name}`,
    description: "แชร์เฉพาะลิงก์ของบริการ ไม่มีข้อมูลของคุณหรือแชตของคุณ",
    share: "แชร์",
    postOnX: "โพสต์บน X",
    newTab: " (เปิดในแท็บใหม่)",
    copyLink: "คัดลอกลิงก์",
    linkCopied: "คัดลอกลิงก์แล้ว",
    copyFailed: "คัดลอกไม่ได้ เลือกลิงก์แล้วคัดลอกเอง",
    shareFailed: "แชร์ไม่ได้ ลองวิธีอื่น",
    close: "ปิด",
  },
};
