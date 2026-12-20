import type { Localized } from "../../i18n/locale";
import type { ThemeChoice } from "./preference";

export const THEME_COPY: Localized<{
  /** The settings row, the chat menu entry and the dialog title. */
  title: string;
  description: string;
  choices: Record<ThemeChoice, string>;
  /** Under "device": what it resolves to. */
  deviceHint: string;
  close: string;
}> = {
  ja: {
    title: "テーマ",
    description: "画面の色を選べます。この端末だけに保存され、会話の途中でもすぐに切り替わります。",
    choices: {
      device: "端末の設定に合わせる",
      "acid-green": "Acid Green（標準）",
      dark: "ダーク",
      sand: "サンド",
      mist: "ミスト",
    },
    deviceHint: "端末がダークモードならダーク、それ以外は Acid Green になります。",
    close: "閉じる",
  },
  en: {
    title: "Theme",
    description:
      "Choose the screen colors. Saved on this device only, and applied right away, even during a chat.",
    choices: {
      device: "Match this device",
      "acid-green": "Acid Green (default)",
      dark: "Dark",
      sand: "Sand",
      mist: "Mist",
    },
    deviceHint: "Dark when this device is in dark mode, otherwise Acid Green.",
    close: "Close",
  },
  ko: {
    title: "테마",
    description: "화면 색을 고를 수 있어요. 이 기기에만 저장되고, 채팅 중에도 바로 바뀌어요.",
    choices: {
      device: "기기 설정 따르기",
      "acid-green": "Acid Green (기본)",
      dark: "다크",
      sand: "샌드",
      mist: "미스트",
    },
    deviceHint: "기기가 다크 모드이면 다크, 아니면 Acid Green이 돼요.",
    close: "닫기",
  },
  "zh-Hans": {
    title: "主题",
    description: "选择界面颜色。只保存在这台设备上，聊天中也会立即切换。",
    choices: {
      device: "跟随设备",
      "acid-green": "Acid Green（默认）",
      dark: "深色",
      sand: "沙色",
      mist: "雾蓝",
    },
    deviceHint: "设备为深色模式时使用深色，否则使用 Acid Green。",
    close: "关闭",
  },
  "zh-Hant": {
    title: "主題",
    description: "選擇畫面顏色。只儲存在這台裝置上，聊天中也會立即切換。",
    choices: {
      device: "跟隨裝置",
      "acid-green": "Acid Green（預設）",
      dark: "深色",
      sand: "沙色",
      mist: "霧藍",
    },
    deviceHint: "裝置為深色模式時使用深色，否則使用 Acid Green。",
    close: "關閉",
  },
  es: {
    title: "Tema",
    description:
      "Elige los colores de la pantalla. Se guarda solo en este dispositivo y se aplica al instante, incluso durante un chat.",
    choices: {
      device: "Según el dispositivo",
      "acid-green": "Acid Green (predeterminado)",
      dark: "Oscuro",
      sand: "Arena",
      mist: "Niebla",
    },
    deviceHint: "Oscuro si el dispositivo está en modo oscuro; si no, Acid Green.",
    close: "Cerrar",
  },
  fr: {
    title: "Thème",
    description:
      "Choisissez les couleurs de l’écran. Enregistré sur cet appareil uniquement et appliqué tout de suite, même pendant une discussion.",
    choices: {
      device: "Comme l’appareil",
      "acid-green": "Acid Green (par défaut)",
      dark: "Sombre",
      sand: "Sable",
      mist: "Brume",
    },
    deviceHint: "Sombre si l’appareil est en mode sombre, sinon Acid Green.",
    close: "Fermer",
  },
  th: {
    title: "ธีม",
    description: "เลือกสีของหน้าจอ บันทึกไว้ในอุปกรณ์นี้เท่านั้น และเปลี่ยนทันทีแม้ระหว่างแชต",
    choices: {
      device: "ตามการตั้งค่าอุปกรณ์",
      "acid-green": "Acid Green (มาตรฐาน)",
      dark: "มืด",
      sand: "ทราย",
      mist: "หมอก",
    },
    deviceHint: "ใช้ธีมมืดเมื่ออุปกรณ์อยู่ในโหมดมืด นอกนั้นใช้ Acid Green",
    close: "ปิด",
  },
};
