import type { MatchingErrorKind, MatchingViewState } from "./matchingState";

/**
 * User-facing text for the matchmaking screen. Plain language only: no error codes, ids,
 * user counts or wait-time estimates.
 */

export interface ErrorCopy {
  title: string;
  body: string;
  /** Label of the retry action, or null when retrying is not offered (e.g. maintenance). */
  retryLabel: string | null;
  /** Whether a "back to home" action is offered. */
  home: boolean;
}

export const ERROR_COPY: Record<MatchingErrorKind, ErrorCopy> = {
  busy: {
    title: "いまは混み合っています",
    body: "少し時間をおいて、もう一度お試しください。",
    retryLabel: "もう一度さがす",
    home: true,
  },
  rate_limited: {
    title: "少しだけお待ちください",
    body: "短い間に何度もさがすことはできません。少し時間をおいてから、もう一度お試しください。",
    retryLabel: "もう一度さがす",
    home: true,
  },
  session: {
    title: "もう一度はじめてください",
    body: "接続の有効期限が切れました。お手数ですが、最初からやり直してください。",
    retryLabel: "もう一度はじめる",
    home: true,
  },
  replaced: {
    title: "別のタブで開かれています",
    body: "chatpop は同時にひとつのタブでだけ使えます。このタブで続けると、もう一方は終了します。",
    retryLabel: "このタブで続ける",
    home: true,
  },
  outdated: {
    title: "chatpop が更新されました",
    body: "新しいバージョンを使うため、ページを再読み込みしてください。",
    retryLabel: "再読み込みする",
    home: false,
  },
  unavailable: {
    title: "ただいま休止中です",
    body: "メンテナンスなどのため、現在ご利用いただけません。時間をおいてお越しください。",
    retryLabel: null,
    home: true,
  },
  connection: {
    title: "接続が切れました",
    body: "通信が不安定なようです。もう一度さがしてみてください。",
    retryLabel: "もう一度さがす",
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
