import type { Reaction } from "../../../shared/types";
import type { Localized } from "../../i18n/locale";

/** Words for POP Reactions (plan §10). Reaction ids stay language-independent; only labels change. */
export interface ReactionCopy {
  /** Visible name of each reaction (tooltip). */
  names: Readonly<Record<Reaction, string>>;
  /** Accessible name of each button. */
  send: (name: string) => string;
  /** Accessible name of the button group. */
  group: string;
  /** Short reason shown while the buttons wait for the limit. */
  wait: string;
  /** Screen-reader announcement of a received reaction. */
  received: (name: string) => string;
  /** Chat-menu switch that shows or hides the partner's reactions. */
  showReceived: string;
  /** Visible state of that switch. */
  on: string;
  off: string;
}

const NAMES: Readonly<Record<Reaction, string>> = {
  good: "Good",
  heart: "Heart",
  laugh: "Laugh",
  celebrate: "Celebrate",
  pop: "POP",
};

export const REACTION_COPY: Localized<ReactionCopy> = {
  ja: {
    names: NAMES,
    send: (name) => `${name}を送る`,
    group: "リアクション",
    wait: "少し待つと送れます",
    received: (name) => `相手のリアクション: ${name}`,
    showReceived: "相手のリアクション",
    on: "オン",
    off: "オフ",
  },
  en: {
    names: NAMES,
    send: (name) => `Send ${name}`,
    group: "Reactions",
    wait: "Wait a moment to send another",
    received: (name) => `Partner reacted: ${name}`,
    showReceived: "Show partner's reactions",
    on: "On",
    off: "Off",
  },
  ko: {
    names: NAMES,
    send: (name) => `${name} 보내기`,
    group: "리액션",
    wait: "잠시 후 보낼 수 있습니다",
    received: (name) => `상대의 리액션: ${name}`,
    showReceived: "상대의 리액션",
    on: "켜짐",
    off: "꺼짐",
  },
  "zh-Hans": {
    names: NAMES,
    send: (name) => `发送 ${name}`,
    group: "表情回应",
    wait: "稍等片刻即可发送",
    received: (name) => `对方的回应：${name}`,
    showReceived: "显示对方的回应",
    on: "开",
    off: "关",
  },
  "zh-Hant": {
    names: NAMES,
    send: (name) => `傳送 ${name}`,
    group: "表情回應",
    wait: "稍等一下即可傳送",
    received: (name) => `對方的回應：${name}`,
    showReceived: "顯示對方的回應",
    on: "開",
    off: "關",
  },
  es: {
    names: NAMES,
    send: (name) => `Enviar ${name}`,
    group: "Reacciones",
    wait: "Espera un momento para enviar otra",
    received: (name) => `La otra persona reaccionó: ${name}`,
    showReceived: "Mostrar las reacciones de la otra persona",
    on: "Sí",
    off: "No",
  },
  fr: {
    names: NAMES,
    send: (name) => `Envoyer ${name}`,
    group: "Réactions",
    wait: "Patientez un instant pour en envoyer une autre",
    received: (name) => `Réaction de l’autre personne : ${name}`,
    showReceived: "Afficher les réactions de l’autre personne",
    on: "Oui",
    off: "Non",
  },
  th: {
    names: NAMES,
    send: (name) => `ส่ง ${name}`,
    group: "รีแอคชัน",
    wait: "รอสักครู่จึงจะส่งได้อีก",
    received: (name) => `คู่สนทนาส่งรีแอคชัน: ${name}`,
    showReceived: "แสดงรีแอคชันของคู่สนทนา",
    on: "เปิด",
    off: "ปิด",
  },
};
