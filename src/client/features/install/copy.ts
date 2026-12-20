import type { Localized } from "../../i18n/locale";

/** The top page's "add to home screen" guidance (PWA-01). */
export interface InstallCopy {
  title: string;
  /** Under the title where the browser can install with a button. */
  promptText: string;
  install: string;
  /** Safari on iPhone / iPad: the steps around the Share icon. */
  iosBefore: string;
  iosShare: string;
  iosAfter: string;
  dismiss: string;
}

export const INSTALL_COPY: Localized<InstallCopy> = {
  ja: {
    title: "ホーム画面に追加",
    promptText: "アプリのように、すぐに開けます。",
    install: "追加する",
    iosBefore: "Safari の",
    iosShare: "共有ボタン",
    iosAfter: "から「ホーム画面に追加」を選んでください。",
    dismiss: "ホーム画面への追加の案内を閉じる",
  },
  en: {
    title: "Add to Home Screen",
    promptText: "Open it in one tap, like an app.",
    install: "Add",
    iosBefore: "In Safari, tap the",
    iosShare: "Share button",
    iosAfter: "and choose “Add to Home Screen”.",
    dismiss: "Close the Add to Home Screen tip",
  },
  ko: {
    title: "홈 화면에 추가",
    promptText: "앱처럼 바로 열 수 있어요.",
    install: "추가하기",
    iosBefore: "Safari의",
    iosShare: "공유 버튼",
    iosAfter: "에서 '홈 화면에 추가'를 선택하세요.",
    dismiss: "홈 화면 추가 안내 닫기",
  },
  "zh-Hans": {
    title: "添加到主屏幕",
    promptText: "像应用一样，一点即开。",
    install: "添加",
    iosBefore: "在 Safari 中点按",
    iosShare: "共享按钮",
    iosAfter: "，然后选择“添加到主屏幕”。",
    dismiss: "关闭添加到主屏幕的提示",
  },
  "zh-Hant": {
    title: "加入主畫面",
    promptText: "像 App 一樣，一點就開。",
    install: "加入",
    iosBefore: "在 Safari 中點一下",
    iosShare: "分享按鈕",
    iosAfter: "，然後選擇「加入主畫面」。",
    dismiss: "關閉加入主畫面的提示",
  },
  es: {
    title: "Añadir a pantalla de inicio",
    promptText: "Ábrelo con un toque, como una app.",
    install: "Añadir",
    iosBefore: "En Safari, toca el",
    iosShare: "botón Compartir",
    iosAfter: "y elige «Añadir a pantalla de inicio».",
    dismiss: "Cerrar el aviso de añadir a la pantalla de inicio",
  },
  fr: {
    title: "Ajouter à l’écran d’accueil",
    promptText: "Ouvrez-le d’un geste, comme une app.",
    install: "Ajouter",
    iosBefore: "Dans Safari, touchez le",
    iosShare: "bouton Partager",
    iosAfter: "puis « Sur l’écran d’accueil ».",
    dismiss: "Fermer le conseil d’ajout à l’écran d’accueil",
  },
  th: {
    title: "เพิ่มไปยังหน้าจอโฮม",
    promptText: "เปิดได้ทันทีเหมือนแอป",
    install: "เพิ่ม",
    iosBefore: "ใน Safari แตะ",
    iosShare: "ปุ่มแชร์",
    iosAfter: "แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”",
    dismiss: "ปิดคำแนะนำการเพิ่มไปยังหน้าจอโฮม",
  },
};
