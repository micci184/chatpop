import { LIMITS } from "../../../config/limits";
import type { ChatEndedReason } from "../../../shared/types";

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

/**
 * Progress of one block or report for the last partner (wired to `chat.block` / `chat.report` and
 * their acks by I-21):
 * - `available`: can be started
 * - `sending`: the intent was sent and the ack (`chat.blocked` / `chat.reported`) has not arrived
 * - `done`: acknowledged. For a report this implies nothing about its outcome (protocol §5).
 * - `failed`: rejected (e.g. `rate_limited`, `stale_match`); may be tried again
 * - `unavailable`: no last match to act on (e.g. after `connection_lost`)
 */
export type SafetyActionStatus = "available" | "sending" | "done" | "failed" | "unavailable";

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
  title: "気になることがありましたか？",
  body: "いまの相手を通報したり、ブロックしたりできます。",
  unavailable: "接続が切れたため、この相手の通報やブロックはできません。",
  report: "通報する",
  reportSending: "通報を送信しています…",
  reportDone: "通報を受け付けました。ご協力ありがとうございます。",
  reportFailed: "通報を送信できませんでした。もう一度お試しください。",
  block: "ブロックする",
  blockSending: "ブロックしています…",
  blockDone: "この相手をブロックしました。",
  blockFailed: "ブロックできませんでした。もう一度お試しください。",
} as const;
