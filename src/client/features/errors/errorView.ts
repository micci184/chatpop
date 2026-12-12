import { BRANDING } from "../../../config/branding";
import type { FatalErrorCode } from "../../../shared/protocol";
import type { HttpErrorCode } from "../../../shared/types";
import type { Localized } from "../../i18n/locale";
import type { RetryIntent } from "../matching/matchingState";

/**
 * Kinds of the error screen (plan §8.3). Each maps to plain-language copy and to the actions the
 * user may take. The screen only ever receives a kind: codes, close codes, ids and exception text
 * never reach it.
 *
 * - `session`: `session_invalid` / `session_expired` (WebSocket or HTTP 401); verify again.
 * - `replaced`: `session_replaced`; chatpop is open in another tab (protocol §7). No auto-reconnect.
 * - `outdated`: `unsupported_version`; reload the app.
 * - `unavailable`: `service_unavailable` (emergency stop, protocol §9); no retry is offered and
 *   nothing retries automatically.
 * - `busy`: `server_busy` at upgrade time; reconnect after `retryAfterMs` (see `retryReadyAt`).
 * - `too_many_starts`: HTTP 429 `rate_limited` from `POST /api/session`; verify again later.
 * - `connection`: the connection dropped or could not be opened (close 1006 / 4500, network error).
 * - `unknown`: anything else (`policy_violation`, HTTP 4xx/5xx without a better match).
 */
export type AppErrorKind =
  | "session"
  | "replaced"
  | "outdated"
  | "unavailable"
  | "busy"
  | "too_many_starts"
  | "connection"
  | "unknown";

/**
 * HTTP errors this screen can show. `turnstile_failed` is not one of them: every Turnstile /
 * session-creation retry happens in the landing page's human check (I-19), which renders a fresh
 * widget, so this screen has no second path for it (docs/client-state.md).
 */
export type AppHttpErrorCode = Exclude<HttpErrorCode, "turnstile_failed">;

/** What failed, as the connection owner (I-18 / I-19) sees it. */
export type AppErrorSource =
  | { type: "protocol"; code: FatalErrorCode }
  | { type: "http"; code: AppHttpErrorCode }
  | { type: "connection_lost" };

const PROTOCOL_KIND: Record<FatalErrorCode, AppErrorKind> = {
  session_invalid: "session",
  session_expired: "session",
  session_replaced: "replaced",
  unsupported_version: "outdated",
  service_unavailable: "unavailable",
  server_busy: "busy",
  policy_violation: "unknown",
};

const HTTP_KIND: Record<AppHttpErrorCode, AppErrorKind> = {
  session_invalid: "session",
  service_unavailable: "unavailable",
  rate_limited: "too_many_starts",
  invalid_request: "unknown",
  unsupported_media_type: "unknown",
  forbidden_origin: "unknown",
  upgrade_required: "unknown",
  not_found: "unknown",
  internal_error: "unknown",
};

/** Map a failure to the error screen's kind. The code itself is not kept. */
export function errorKindFor(source: AppErrorSource): AppErrorKind {
  switch (source.type) {
    case "protocol":
      return PROTOCOL_KIND[source.code];
    case "http":
      return HTTP_KIND[source.code];
    case "connection_lost":
      return "connection";
  }
}

export interface AppErrorCopy {
  title: string;
  body: string;
  /** The retry action, or null when none is offered (maintenance). */
  retry: { label: string; intent: RetryIntent } | null;
  /** Whether "back to home" is offered. */
  home: boolean;
}

export const APP_ERROR_COPY: Record<AppErrorKind, AppErrorCopy> = {
  session: {
    title: "もう一度はじめてください",
    body: "接続を確認できませんでした。お手数ですが、もう一度確認をしてからはじめてください。",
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
    body: "メンテナンスなどのため、現在ご利用いただけません。時間をおいてからお越しください。",
    retry: null,
    home: true,
  },
  busy: {
    title: "いまは混み合っています",
    body: "少し時間をおいて、もう一度お試しください。",
    retry: { label: "もう一度ためす", intent: "search" },
    home: true,
  },
  too_many_starts: {
    title: "少しだけお待ちください",
    body: "短い間に何度もはじめることはできません。少し時間をおいてから、もう一度お試しください。",
    retry: { label: "もう一度ためす", intent: "verify" },
    home: true,
  },
  connection: {
    title: "接続が切れました",
    body: "通信が不安定なようです。電波のよい場所で、もう一度お試しください。",
    retry: { label: "もう一度ためす", intent: "search" },
    home: true,
  },
  unknown: {
    title: "うまくいきませんでした",
    body: "問題が起きたため、続けられませんでした。少し時間をおいて、もう一度お試しください。",
    retry: { label: "もう一度ためす", intent: "search" },
    home: true,
  },
};

export const ERROR_HOME_LABEL = "ホームへ";

export const ERROR_RETRY_COPY = {
  /** Shown while the server asked to wait (`retryAfterMs`); no countdown. */
  wait: "少し時間をおいてから、もう一度ためせます。",
  /** Announced when the retry becomes usable. */
  ready: "もう一度ためせるようになりました。",
} as const;

export const APP_ERROR_COPY_I18N: Localized<Record<AppErrorKind, AppErrorCopy>> = {
  ja: APP_ERROR_COPY,
  en: {
    session: {
      title: "Please start again",
      body: "We couldn't confirm your connection. Sorry, please complete the check again to start.",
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
    busy: {
      title: "It's busy right now",
      body: "Please wait a little and try again.",
      retry: { label: "Try again", intent: "search" },
      home: true,
    },
    too_many_starts: {
      title: "Just a moment",
      body: "You can't start that often in a short time. Please wait a little, then try again.",
      retry: { label: "Try again", intent: "verify" },
      home: true,
    },
    connection: {
      title: "Connection lost",
      body: "Your connection seems unstable. Please try again somewhere with a better signal.",
      retry: { label: "Try again", intent: "search" },
      home: true,
    },
    unknown: {
      title: "Something went wrong",
      body: "A problem stopped us from continuing. Please wait a little and try again.",
      retry: { label: "Try again", intent: "search" },
      home: true,
    },
  },
};

export const ERROR_HOME_LABEL_I18N: Localized<string> = { ja: ERROR_HOME_LABEL, en: "Home" };

export const ERROR_RETRY_COPY_I18N: Localized<Record<keyof typeof ERROR_RETRY_COPY, string>> = {
  ja: ERROR_RETRY_COPY,
  en: {
    wait: "You can try again after a short wait.",
    ready: "You can try again now.",
  },
};

/**
 * Local time from which a retry makes sense after an error that carried `retryAfterMs`
 * (`server_busy`, HTTP 429 with `Retry-After`). I-18 keeps `retryAvailable` false until then.
 */
export function retryReadyAt(receivedAt: number, retryAfterMs: number | undefined): number {
  return receivedAt + (retryAfterMs ?? 0);
}
