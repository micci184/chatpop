import { LIMITS } from "../../../config/limits";
import type { ChatEndedReason } from "../../../shared/types";
import type { Localized } from "../../i18n/locale";
import type { SafetyActionStatus } from "../safety/status";

/**
 * View model of the end screen (plan §8.3, protocol §4–§5). The connection owner (I-18) builds it
 * from protocol events; the screen itself holds none of this state.
 */

/**
 * Why the chat ended:
 * - a `chat.ended` reason from the server, from this user's point of view. Being blocked arrives
 *   as `partner_left` (protocol §5), so the blocked side can never tell.
 * - `connection_lost`: this user's own connection dropped (close 1006 / 4500 or a missed pong,
 *   protocol §6). The chat is over and never restored; the server forgets the last match on a new
 *   connection, so blocking or reporting that partner is no longer possible (threat-model.md).
 */
export type EndReason = ChatEndedReason | "connection_lost";

/**
 * Whether "search again" can be used right now. The server enforces `LIMITS.requeueCooldownMs`
 * (an early `queue.join` gets `rate_limited` + `retryAfterMs`); I-18 decides the status from the
 * end time (see `requeueReadyAt`) or that answer. The screen shows no countdown.
 * - `ready`: the button sends `queue.join`
 * - `cooldown`: the button is disabled and a short "wait a moment" note is shown
 * - `joining`: `queue.join` was sent; the waiting screen takes over on `queue.waiting`
 */
export type RequeueStatus = "ready" | "cooldown" | "joining";

export type { SafetyActionStatus } from "../safety/status";

/** Local time from which `queue.join` will be accepted after a chat that ended at `endedAt`. */
export function requeueReadyAt(endedAt: number): number {
  return endedAt + LIMITS.requeueCooldownMs;
}

/** Default block / report availability for an end reason, before any block or report happened. */
export function initialSafetyStatus(reason: EndReason): {
  block: SafetyActionStatus;
  report: SafetyActionStatus;
} {
  switch (reason) {
    case "connection_lost":
      return { block: "unavailable", report: "unavailable" };
    case "blocked":
      return { block: "done", report: "available" };
    default:
      return { block: "available", report: "available" };
  }
}

export interface EndedCopy {
  title: string;
  body: string;
}

/** Plain-language end reasons. The partner is never identified, and a block is never revealed. */
export const ENDED_COPY: Record<EndReason, EndedCopy> = {
  left: {
    title: "会話を終了しました",
    body: "おつかれさまでした。また話したくなったら、いつでもどうぞ。",
  },
  partner_left: {
    title: "相手が会話を終了しました",
    body: "この会話はここまでです。また新しい誰かと話してみませんか？",
  },
  partner_disconnected: {
    title: "相手との接続が切れました",
    body: "相手の通信が切れたため、会話は終了しました。",
  },
  blocked: {
    title: "相手をブロックしました",
    body: "会話は終了しました。このセッションのあいだ、この相手とはマッチしません。",
  },
  connection_lost: {
    title: "接続が切れました",
    body: "通信が切れたため、会話は終了しました。終了した会話を再開することはできません。",
  },
};

export const ENDED_ACTIONS = {
  searchAgain: "もう一度さがす",
  joining: "さがしています…",
  cooldown: "少しだけ待ってから、もう一度さがせます。",
  ready: "もう一度さがせるようになりました。",
  home: "ホームへ",
} as const;

export const SAFETY_SECTION_COPY = {
  title: "通報・ブロック",
  body: "いまの相手を通報したり、ブロックしたりできます。",
  unavailable: "接続が切れたため、この相手の通報やブロックはできません。",
  report: "通報",
  block: "ブロック",
} as const;

export const ENDED_COPY_I18N: Localized<Record<EndReason, EndedCopy>> = {
  ja: ENDED_COPY,
  en: {
    left: {
      title: "You ended the chat",
      body: "Thanks for chatting. Come back whenever you feel like talking.",
    },
    partner_left: {
      title: "The other person ended the chat",
      body: "This chat is over. Want to talk with someone new?",
    },
    partner_disconnected: {
      title: "The other person got disconnected",
      body: "Their connection dropped, so the chat has ended.",
    },
    blocked: {
      title: "You blocked this person",
      body: "The chat has ended. You won't be matched with this person for the rest of this session.",
    },
    connection_lost: {
      title: "Connection lost",
      body: "Your connection dropped, so the chat has ended. An ended chat can't be resumed.",
    },
  },
  ko: {
    left: {
      title: "대화를 종료했습니다",
      body: "수고하셨습니다. 또 이야기하고 싶을 때 언제든지 오세요.",
    },
    partner_left: {
      title: "상대가 대화를 종료했습니다",
      body: "이 대화는 여기까지입니다. 새로운 누군가와 이야기해 볼까요?",
    },
    partner_disconnected: {
      title: "상대와의 연결이 끊겼습니다",
      body: "상대의 연결이 끊겨 대화가 종료되었습니다.",
    },
    blocked: {
      title: "상대를 차단했습니다",
      body: "대화가 종료되었습니다. 이번 세션 동안 이 상대와는 매칭되지 않습니다.",
    },
    connection_lost: {
      title: "연결이 끊겼습니다",
      body: "연결이 끊겨 대화가 종료되었습니다. 종료된 대화는 다시 시작할 수 없습니다.",
    },
  },
  "zh-Hans": {
    left: {
      title: "你已结束聊天",
      body: "辛苦了。想聊天的时候随时再来。",
    },
    partner_left: {
      title: "对方已结束聊天",
      body: "这段聊天到此为止。要不要和新的人聊聊？",
    },
    partner_disconnected: {
      title: "与对方的连接已断开",
      body: "对方的网络连接已断开，聊天已结束。",
    },
    blocked: {
      title: "你已屏蔽对方",
      body: "聊天已结束。在本次会话期间，你不会再与此人匹配。",
    },
    connection_lost: {
      title: "连接已断开",
      body: "网络连接已断开，聊天已结束。已结束的聊天无法恢复。",
    },
  },
  "zh-Hant": {
    left: {
      title: "你已結束聊天",
      body: "辛苦了。想聊天的時候隨時再來。",
    },
    partner_left: {
      title: "對方已結束聊天",
      body: "這段聊天到此為止。要不要和新的人聊聊？",
    },
    partner_disconnected: {
      title: "與對方的連線已中斷",
      body: "對方的網路連線已中斷，聊天已結束。",
    },
    blocked: {
      title: "你已封鎖對方",
      body: "聊天已結束。在本次工作階段期間，你不會再與此人配對。",
    },
    connection_lost: {
      title: "連線已中斷",
      body: "網路連線已中斷，聊天已結束。已結束的聊天無法恢復。",
    },
  },
  es: {
    left: {
      title: "Terminaste el chat",
      body: "Gracias por charlar. Vuelve cuando te apetezca hablar.",
    },
    partner_left: {
      title: "La otra persona terminó el chat",
      body: "Este chat ha terminado. ¿Quieres hablar con alguien nuevo?",
    },
    partner_disconnected: {
      title: "La otra persona se desconectó",
      body: "Su conexión se cortó, así que el chat ha terminado.",
    },
    blocked: {
      title: "Bloqueaste a esta persona",
      body: "El chat ha terminado. No volverás a coincidir con esta persona durante esta sesión.",
    },
    connection_lost: {
      title: "Se perdió la conexión",
      body: "Tu conexión se cortó, así que el chat ha terminado. Un chat terminado no se puede retomar.",
    },
  },
  fr: {
    left: {
      title: "Vous avez terminé la discussion",
      body: "Merci pour cet échange. Revenez quand vous voulez.",
    },
    partner_left: {
      title: "L’autre personne a terminé la discussion",
      body: "Cette discussion est terminée. Envie de parler avec quelqu’un d’autre ?",
    },
    partner_disconnected: {
      title: "L’autre personne a été déconnectée",
      body: "Sa connexion a été coupée, la discussion est donc terminée.",
    },
    blocked: {
      title: "Vous avez bloqué cette personne",
      body: "La discussion est terminée. Vous ne serez plus mis en relation avec cette personne pendant cette session.",
    },
    connection_lost: {
      title: "Connexion perdue",
      body: "Votre connexion a été coupée, la discussion est donc terminée. Une discussion terminée ne peut pas reprendre.",
    },
  },
  th: {
    left: {
      title: "คุณจบการสนทนาแล้ว",
      body: "ขอบคุณที่มาคุยกัน อยากคุยอีกเมื่อไรก็กลับมาได้เสมอ",
    },
    partner_left: {
      title: "คู่สนทนาจบการสนทนาแล้ว",
      body: "การสนทนานี้จบแล้ว ลองคุยกับคนใหม่ดูไหม",
    },
    partner_disconnected: {
      title: "คู่สนทนาหลุดการเชื่อมต่อ",
      body: "การเชื่อมต่อของอีกฝ่ายขาดหาย การสนทนาจึงจบลง",
    },
    blocked: {
      title: "คุณบล็อกคนนี้แล้ว",
      body: "การสนทนาจบแล้ว คุณจะไม่ถูกจับคู่กับคนนี้อีกตลอดเซสชันนี้",
    },
    connection_lost: {
      title: "การเชื่อมต่อขาดหาย",
      body: "การเชื่อมต่อของคุณขาดหาย การสนทนาจึงจบลง การสนทนาที่จบแล้วจะกลับมาคุยต่อไม่ได้",
    },
  },
};

export const ENDED_ACTIONS_I18N: Localized<Record<keyof typeof ENDED_ACTIONS, string>> = {
  ja: ENDED_ACTIONS,
  en: {
    searchAgain: "Search again",
    joining: "Searching…",
    cooldown: "You can search again in a moment.",
    ready: "You can search again now.",
    home: "Home",
  },
  ko: {
    searchAgain: "다시 찾기",
    joining: "찾는 중…",
    cooldown: "잠시 후 다시 찾을 수 있습니다.",
    ready: "이제 다시 찾을 수 있습니다.",
    home: "홈으로",
  },
  "zh-Hans": {
    searchAgain: "再找一次",
    joining: "正在寻找…",
    cooldown: "稍等片刻即可再次寻找。",
    ready: "现在可以再次寻找了。",
    home: "返回首页",
  },
  "zh-Hant": {
    searchAgain: "再找一次",
    joining: "正在尋找…",
    cooldown: "稍等一下即可再次尋找。",
    ready: "現在可以再次尋找了。",
    home: "回到首頁",
  },
  es: {
    searchAgain: "Buscar de nuevo",
    joining: "Buscando…",
    cooldown: "Podrás buscar de nuevo en un momento.",
    ready: "Ya puedes buscar de nuevo.",
    home: "Inicio",
  },
  fr: {
    searchAgain: "Chercher à nouveau",
    joining: "Recherche…",
    cooldown: "Vous pourrez chercher à nouveau dans un instant.",
    ready: "Vous pouvez chercher à nouveau.",
    home: "Accueil",
  },
  th: {
    searchAgain: "หาอีกครั้ง",
    joining: "กำลังหา…",
    cooldown: "รอสักครู่แล้วหาอีกครั้งได้",
    ready: "หาอีกครั้งได้แล้ว",
    home: "หน้าแรก",
  },
};

export const SAFETY_SECTION_COPY_I18N: Localized<Record<keyof typeof SAFETY_SECTION_COPY, string>> =
  {
    ja: SAFETY_SECTION_COPY,
    en: {
      title: "Report or block",
      body: "You can report or block the person you just talked with.",
      unavailable: "The connection dropped, so this person can't be reported or blocked.",
      report: "Report",
      block: "Block",
    },
    ko: {
      title: "신고·차단",
      body: "방금 대화한 상대를 신고하거나 차단할 수 있습니다.",
      unavailable: "연결이 끊겨 이 상대를 신고하거나 차단할 수 없습니다.",
      report: "신고",
      block: "차단",
    },
    "zh-Hans": {
      title: "举报与屏蔽",
      body: "你可以举报或屏蔽刚才的聊天对象。",
      unavailable: "连接已断开，无法举报或屏蔽此人。",
      report: "举报",
      block: "屏蔽",
    },
    "zh-Hant": {
      title: "檢舉與封鎖",
      body: "你可以檢舉或封鎖剛才的聊天對象。",
      unavailable: "連線已中斷，無法檢舉或封鎖此人。",
      report: "檢舉",
      block: "封鎖",
    },
    es: {
      title: "Denunciar o bloquear",
      body: "Puedes denunciar o bloquear a la persona con la que acabas de hablar.",
      unavailable:
        "La conexión se cortó, así que no se puede denunciar ni bloquear a esta persona.",
      report: "Denunciar",
      block: "Bloquear",
    },
    fr: {
      title: "Signaler ou bloquer",
      body: "Vous pouvez signaler ou bloquer la personne avec qui vous venez de parler.",
      unavailable:
        "La connexion a été coupée : cette personne ne peut plus être signalée ni bloquée.",
      report: "Signaler",
      block: "Bloquer",
    },
    th: {
      title: "รายงานหรือบล็อก",
      body: "คุณรายงานหรือบล็อกคนที่เพิ่งคุยด้วยได้",
      unavailable: "การเชื่อมต่อขาดหาย จึงรายงานหรือบล็อกคนนี้ไม่ได้",
      report: "รายงาน",
      block: "บล็อก",
    },
  };
