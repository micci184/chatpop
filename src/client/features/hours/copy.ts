import { BRANDING } from "../../../config/branding";
import type { Localized } from "../../i18n/locale";

/**
 * Opening-hours wording (HOURS-01), in every display language. Clock times (`time`, `from`, `to`) and
 * the remaining time (`duration`) arrive already formatted for the locale (./format.ts).
 */
export interface HoursCopy {
  /** Landing page while closed: when the next window starts. */
  readonly opensAt: (time: string) => string;
  /** Landing page while closed: how long until then. */
  readonly opensIn: (duration: string) => string;
  /** A remaining time in whole hours and minutes; a part that is 0 is left out (never both). */
  readonly duration: (hours: number, minutes: number) => string;
  /** The daily window. */
  readonly daily: (from: string, to: string) => string;
  /** Landing page while open: when the current window ends. */
  readonly openUntil: (time: string) => string;
  /** Waiting screen after a refused search. */
  readonly closedTitle: string;
  readonly closedBody: (from: string, to: string) => string;
  /** Waiting screen when the window is not known (should not happen: the server only refuses with one). */
  readonly closedBodyUnknown: string;
}

const NAME = BRANDING.name;

/** `3時間12分` / `3 h 12 min`: each part with its unit, joined by `gap`, without the parts that are 0. */
function durationWith(hourUnit: string, minuteUnit: string, gap: string) {
  return (hours: number, minutes: number): string =>
    [hours > 0 ? `${hours}${hourUnit}` : "", minutes > 0 ? `${minutes}${minuteUnit}` : ""]
      .filter(Boolean)
      .join(gap);
}

export const HOURS_COPY_I18N: Localized<HoursCopy> = {
  ja: {
    duration: durationWith("時間", "分", ""),
    opensAt: (time) => `${time} にオープンします`,
    opensIn: (duration) => `あと${duration}`,
    daily: (from, to) => `毎日 ${from}〜${to} に開いています`,
    openUntil: (time) => `${time} まで開いています`,
    closedTitle: "いまは開いていません",
    closedBody: (from, to) =>
      `${NAME} は毎日 ${from}〜${to} に開いています。その時間にまたお越しください。`,
    closedBodyUnknown: "開いている時間にまたお越しください。",
  },
  en: {
    duration: durationWith(" h", " min", " "),
    opensAt: (time) => `Opens at ${time}`,
    opensIn: (duration) => `In ${duration}`,
    daily: (from, to) => `Open daily, ${from}–${to}`,
    openUntil: (time) => `Open until ${time}`,
    closedTitle: "We're closed right now",
    closedBody: (from, to) => `${NAME} is open daily from ${from} to ${to}. Please come back then.`,
    closedBodyUnknown: "Please come back during opening hours.",
  },
  ko: {
    duration: durationWith("시간", "분", " "),
    opensAt: (time) => `${time}에 열려요`,
    opensIn: (duration) => `${duration} 남음`,
    daily: (from, to) => `매일 ${from}~${to}에 열려요`,
    openUntil: (time) => `${time}까지 열려요`,
    closedTitle: "지금은 열려 있지 않아요",
    closedBody: (from, to) =>
      `${NAME}은(는) 매일 ${from}~${to}에 열려요. 그 시간에 다시 찾아 주세요.`,
    closedBodyUnknown: "열려 있는 시간에 다시 찾아 주세요.",
  },
  "zh-Hans": {
    duration: durationWith("小时", "分钟", ""),
    opensAt: (time) => `${time} 开放`,
    opensIn: (duration) => `还有${duration}`,
    daily: (from, to) => `每天 ${from}–${to} 开放`,
    openUntil: (time) => `开放到 ${time}`,
    closedTitle: "现在未开放",
    closedBody: (from, to) => `${NAME} 每天 ${from}–${to} 开放，请在该时段再来。`,
    closedBodyUnknown: "请在开放时段再来。",
  },
  "zh-Hant": {
    duration: durationWith("小時", "分鐘", ""),
    opensAt: (time) => `${time} 開放`,
    opensIn: (duration) => `還有${duration}`,
    daily: (from, to) => `每天 ${from}–${to} 開放`,
    openUntil: (time) => `開放到 ${time}`,
    closedTitle: "目前未開放",
    closedBody: (from, to) => `${NAME} 每天 ${from}–${to} 開放，請在該時段再來。`,
    closedBodyUnknown: "請在開放時段再來。",
  },
  es: {
    duration: durationWith(" h", " min", " "),
    opensAt: (time) => `Abre a las ${time}`,
    opensIn: (duration) => `Faltan ${duration}`,
    daily: (from, to) => `Abierto cada día de ${from} a ${to}`,
    openUntil: (time) => `Abierto hasta las ${time}`,
    closedTitle: "Ahora está cerrado",
    closedBody: (from, to) => `${NAME} abre cada día de ${from} a ${to}. Vuelve a esa hora.`,
    closedBodyUnknown: "Vuelve en el horario de apertura.",
  },
  fr: {
    duration: durationWith(" h", " min", " "),
    opensAt: (time) => `Ouvre à ${time}`,
    opensIn: (duration) => `Dans ${duration}`,
    daily: (from, to) => `Ouvert tous les jours de ${from} à ${to}`,
    openUntil: (time) => `Ouvert jusqu'à ${time}`,
    closedTitle: "C'est fermé pour le moment",
    closedBody: (from, to) =>
      `${NAME} est ouvert tous les jours de ${from} à ${to}. Revenez à ce moment-là.`,
    closedBodyUnknown: "Revenez pendant les heures d'ouverture.",
  },
  th: {
    duration: durationWith(" ชม.", " นาที", " "),
    opensAt: (time) => `เปิด ${time}`,
    opensIn: (duration) => `อีก ${duration}`,
    daily: (from, to) => `เปิดทุกวัน ${from}–${to}`,
    openUntil: (time) => `เปิดถึง ${time}`,
    closedTitle: "ตอนนี้ยังไม่เปิด",
    closedBody: (from, to) => `${NAME} เปิดทุกวัน ${from}–${to} แล้วกลับมาใหม่ในช่วงเวลานั้นนะ`,
    closedBodyUnknown: "กลับมาใหม่ในช่วงเวลาที่เปิดนะ",
  },
};
