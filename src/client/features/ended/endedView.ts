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
  };
