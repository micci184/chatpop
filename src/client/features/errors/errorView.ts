import type { FatalErrorCode } from "../../../shared/protocol";
import type { HttpErrorCode } from "../../../shared/types";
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
 * - `busy`: `server_busy` or HTTP 429; try again later.
 * - `verification`: Turnstile rejected (`turnstile_failed`); start over.
 * - `connection`: the connection dropped or could not be opened (close 1006 / 4500, network error).
 * - `unknown`: anything else (`policy_violation`, HTTP 4xx/5xx without a better match).
 */
export type AppErrorKind =
  | "session"
  | "replaced"
  | "outdated"
  | "unavailable"
  | "busy"
  | "verification"
  | "connection"
  | "unknown";

/** What failed, as the connection owner (I-18 / I-19) sees it. */
export type AppErrorSource =
  | { type: "protocol"; code: FatalErrorCode }
  | { type: "http"; code: HttpErrorCode }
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

const HTTP_KIND: Record<HttpErrorCode, AppErrorKind> = {
  session_invalid: "session",
  service_unavailable: "unavailable",
  rate_limited: "busy",
  turnstile_failed: "verification",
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
    body: "接続の有効期限が切れました。お手数ですが、もう一度確認をしてからはじめてください。",
    retry: { label: "もう一度はじめる", intent: "verify" },
    home: true,
  },
  replaced: {
    title: "別のタブで開かれています",
    body: "chatpop は同時にひとつのタブでだけ使えます。こちらのタブで使うときは、もう一度はじめてください。",
    retry: { label: "このタブで使う", intent: "takeover" },
    home: true,
  },
  outdated: {
    title: "chatpop が更新されました",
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
  verification: {
    title: "確認できませんでした",
    body: "ボットではないことの確認がうまくいきませんでした。もう一度お試しください。",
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
