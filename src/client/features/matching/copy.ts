import { BRANDING } from "../../../config/branding";
import type { MatchingErrorKind, MatchingViewState, RetryIntent } from "./matchingState";

/**
 * User-facing text for the matchmaking screen. Plain language only: no error codes, ids,
 * user counts or wait-time estimates.
 */

export interface ErrorCopy {
  title: string;
  body: string;
  /** The retry action, or null when retrying is not offered (e.g. maintenance). */
  retry: { label: string; intent: RetryIntent } | null;
  /** Whether a "back to home" action is offered. */
  home: boolean;
}

export const ERROR_COPY: Record<MatchingErrorKind, ErrorCopy> = {
  busy: {
    title: "いまは混み合っています",
    body: "少し時間をおいて、もう一度お試しください。",
    retry: { label: "もう一度さがす", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "少しだけお待ちください",
    body: "短い間に何度もさがすことはできません。少し時間をおいてから、もう一度お試しください。",
    retry: { label: "もう一度さがす", intent: "search" },
    home: true,
  },
  session: {
    title: "もう一度はじめてください",
    body: "接続の有効期限が切れました。お手数ですが、最初からやり直してください。",
    retry: { label: "もう一度はじめる", intent: "verify" },
    home: true,
  },
  replaced: {
    title: "別のタブで開かれています",
    body: `${BRANDING.name} は同時にひとつのタブでだけ使えます。こちらのタブで使うときは、もう一度はじめてください。`,
    retry: { label: "このタブで使う", intent: "takeover" },
    home: true,
  },
  outdated: {
    title: `${BRANDING.name} が更新されました`,
    body: "新しいバージョンを使うため、ページを再読み込みしてください。",
    retry: { label: "再読み込みする", intent: "reload" },
    home: false,
  },
  unavailable: {
    title: "ただいま休止中です",
    body: "メンテナンスなどのため、現在ご利用いただけません。時間をおいてお越しください。",
    retry: null,
    home: true,
  },
  connection: {
    title: "接続が切れました",
    body: "通信が不安定なようです。もう一度さがしてみてください。",
    retry: { label: "もう一度さがす", intent: "search" },
    home: true,
  },
  failed: {
    title: "うまくいきませんでした",
    body: "相手をさがせませんでした。少し時間をおいて、もう一度お試しください。",
    retry: { label: "もう一度さがす", intent: "search" },
    home: true,
  },
};

export const WAITING_COPY = {
  title: "話し相手をさがしています",
  body: "見つかったら、そのままチャットがはじまります。",
  cancel: "キャンセル",
  cancelling: "キャンセル中…",
} as const;

export const CANCELLED_COPY = {
  title: "さがすのをやめました",
  body: "また話したくなったら、いつでもどうぞ。",
} as const;

export const EXPIRED_COPY = {
  title: "今回は相手が見つかりませんでした",
  body: "時間をおいて、もう一度さがしてみてください。",
} as const;

export const MATCHED_COPY = {
  title: "相手が見つかりました",
  body: "チャットをはじめます。",
} as const;

export const RETRY_LABEL = "もう一度さがす";
export const HOME_LABEL = "ホームへ";

/** Text announced through the live region when the state changes. */
export function statusAnnouncement(state: MatchingViewState): string {
  switch (state.status) {
    case "waiting":
      return state.cancelling ? WAITING_COPY.cancelling : WAITING_COPY.title;
    case "cancelled":
      return CANCELLED_COPY.title;
    case "expired":
      return EXPIRED_COPY.title;
    case "matched":
      return `${MATCHED_COPY.title}。${MATCHED_COPY.body}`;
    case "error":
      return ERROR_COPY[state.kind].title;
  }
}
