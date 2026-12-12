import { BRANDING } from "../../../config/branding";
import type { Locale, Localized } from "../../i18n/locale";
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

export const ERROR_COPY_EN: Record<MatchingErrorKind, ErrorCopy> = {
  busy: {
    title: "It's busy right now",
    body: "Please wait a little and try again.",
    retry: { label: "Search again", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "Just a moment",
    body: "You can't search that often in a short time. Please wait a little, then try again.",
    retry: { label: "Search again", intent: "search" },
    home: true,
  },
  session: {
    title: "Please start again",
    body: "Your connection has expired. Sorry, please start over.",
    retry: { label: "Start again", intent: "verify" },
    home: true,
  },
  replaced: {
    title: "Open in another tab",
    body: `${BRANDING.name} works in one tab at a time. To use it in this tab, start again.`,
    retry: { label: "Use this tab", intent: "takeover" },
    home: true,
  },
  outdated: {
    title: `${BRANDING.name} has been updated`,
    body: "Please reload the page to use the new version.",
    retry: { label: "Reload", intent: "reload" },
    home: false,
  },
  unavailable: {
    title: "Taking a break",
    body: "The service is unavailable right now, for example for maintenance. Please come back later.",
    retry: null,
    home: true,
  },
  connection: {
    title: "Connection lost",
    body: "Your connection seems unstable. Try searching again.",
    retry: { label: "Search again", intent: "search" },
    home: true,
  },
  failed: {
    title: "Something went wrong",
    body: "We couldn't find anyone. Please wait a little and try again.",
    retry: { label: "Search again", intent: "search" },
    home: true,
  },
};

export const ERROR_COPY_I18N: Localized<Record<MatchingErrorKind, ErrorCopy>> = {
  ja: ERROR_COPY,
  en: ERROR_COPY_EN,
};

export const WAITING_COPY = {
  title: "誰かをさがしてるよ",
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

type TitleBody = { readonly title: string; readonly body: string };

export const WAITING_COPY_I18N: Localized<Record<keyof typeof WAITING_COPY, string>> = {
  ja: WAITING_COPY,
  en: {
    title: "Looking for someone…",
    body: "Once someone is found, the chat starts right away.",
    cancel: "Cancel",
    cancelling: "Cancelling…",
  },
};

export const CANCELLED_COPY_I18N: Localized<TitleBody> = {
  ja: CANCELLED_COPY,
  en: { title: "Search stopped", body: "Come back whenever you feel like talking." },
};

export const EXPIRED_COPY_I18N: Localized<TitleBody> = {
  ja: EXPIRED_COPY,
  en: { title: "No one was found this time", body: "Please try searching again a bit later." },
};

export const MATCHED_COPY_I18N: Localized<TitleBody> = {
  ja: MATCHED_COPY,
  en: { title: "Found someone", body: "Starting the chat." },
};

export const RETRY_LABEL_I18N: Localized<string> = { ja: RETRY_LABEL, en: "Search again" };
export const HOME_LABEL_I18N: Localized<string> = { ja: HOME_LABEL, en: "Home" };

/** Text announced through the live region when the state changes. */
export function statusAnnouncement(state: MatchingViewState, locale: Locale = "ja"): string {
  switch (state.status) {
    case "waiting": {
      const copy = WAITING_COPY_I18N[locale];
      return state.cancelling ? copy.cancelling : copy.title;
    }
    case "cancelled":
      return CANCELLED_COPY_I18N[locale].title;
    case "expired":
      return EXPIRED_COPY_I18N[locale].title;
    case "matched": {
      const copy = MATCHED_COPY_I18N[locale];
      return locale === "ja" ? `${copy.title}。${copy.body}` : `${copy.title}. ${copy.body}`;
    }
    case "error":
      return ERROR_COPY_I18N[locale][state.kind].title;
  }
}
