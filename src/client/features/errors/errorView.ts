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
export type AppHttpErrorCode = Exclude<
  HttpErrorCode,
  // Only `/api/passport` answers these, and the Passport UI handles them itself (PASS-03 / PASS-04).
  "turnstile_failed" | "passport_signed_out" | "recovery_failed" | "capacity_reached"
>;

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
  ko: {
    session: {
      title: "다시 시작해 주세요",
      body: "연결을 확인하지 못했습니다. 번거로우시겠지만 확인을 다시 거쳐 시작해 주세요.",
      retry: { label: "다시 시작하기", intent: "verify" },
      home: true,
    },
    replaced: {
      title: "다른 탭에서 열려 있습니다",
      body: `${BRANDING.name}는 한 번에 하나의 탭에서만 사용할 수 있습니다. 이 탭에서 사용하려면 다시 시작해 주세요.`,
      retry: { label: "이 탭에서 사용하기", intent: "takeover" },
      home: true,
    },
    outdated: {
      title: `${BRANDING.name}가 업데이트되었습니다`,
      body: "새 버전을 사용하려면 페이지를 새로고침해 주세요.",
      retry: { label: "새로고침", intent: "reload" },
      home: false,
    },
    unavailable: {
      title: "지금은 쉬는 중입니다",
      body: "점검 등으로 현재 이용할 수 없습니다. 잠시 후 다시 방문해 주세요.",
      retry: null,
      home: true,
    },
    busy: {
      title: "지금은 사용자가 많습니다",
      body: "잠시 후 다시 시도해 주세요.",
      retry: { label: "다시 시도", intent: "search" },
      home: true,
    },
    too_many_starts: {
      title: "잠시만 기다려 주세요",
      body: "짧은 시간에 여러 번 시작할 수 없습니다. 잠시 후 다시 시도해 주세요.",
      retry: { label: "다시 시도", intent: "verify" },
      home: true,
    },
    connection: {
      title: "연결이 끊겼습니다",
      body: "연결이 불안정한 것 같습니다. 신호가 좋은 곳에서 다시 시도해 주세요.",
      retry: { label: "다시 시도", intent: "search" },
      home: true,
    },
    unknown: {
      title: "문제가 발생했습니다",
      body: "문제가 생겨 계속할 수 없었습니다. 잠시 후 다시 시도해 주세요.",
      retry: { label: "다시 시도", intent: "search" },
      home: true,
    },
  },
  "zh-Hans": {
    session: {
      title: "请重新开始",
      body: "无法确认你的连接。抱歉，请重新完成验证后开始。",
      retry: { label: "重新开始", intent: "verify" },
      home: true,
    },
    replaced: {
      title: "已在其他标签页中打开",
      body: `${BRANDING.name} 一次只能在一个标签页中使用。要在此标签页中使用，请重新开始。`,
      retry: { label: "在此标签页使用", intent: "takeover" },
      home: true,
    },
    outdated: {
      title: `${BRANDING.name} 已更新`,
      body: "请刷新页面以使用新版本。",
      retry: { label: "刷新", intent: "reload" },
      home: false,
    },
    unavailable: {
      title: "暂停服务中",
      body: "由于维护等原因，目前无法使用。请稍后再来。",
      retry: null,
      home: true,
    },
    busy: {
      title: "当前人数较多",
      body: "请稍等片刻后再试。",
      retry: { label: "再试一次", intent: "search" },
      home: true,
    },
    too_many_starts: {
      title: "请稍等一下",
      body: "短时间内无法多次开始。请稍等片刻后再试。",
      retry: { label: "再试一次", intent: "verify" },
      home: true,
    },
    connection: {
      title: "连接已断开",
      body: "网络似乎不稳定。请在信号较好的地方再试一次。",
      retry: { label: "再试一次", intent: "search" },
      home: true,
    },
    unknown: {
      title: "出了点问题",
      body: "发生问题，无法继续。请稍等片刻后再试。",
      retry: { label: "再试一次", intent: "search" },
      home: true,
    },
  },
  "zh-Hant": {
    session: {
      title: "請重新開始",
      body: "無法確認你的連線。抱歉，請重新完成驗證後開始。",
      retry: { label: "重新開始", intent: "verify" },
      home: true,
    },
    replaced: {
      title: "已在其他分頁中開啟",
      body: `${BRANDING.name} 一次只能在一個分頁中使用。要在此分頁中使用，請重新開始。`,
      retry: { label: "在此分頁使用", intent: "takeover" },
      home: true,
    },
    outdated: {
      title: `${BRANDING.name} 已更新`,
      body: "請重新整理頁面以使用新版本。",
      retry: { label: "重新整理", intent: "reload" },
      home: false,
    },
    unavailable: {
      title: "暫停服務中",
      body: "由於維護等原因，目前無法使用。請稍後再來。",
      retry: null,
      home: true,
    },
    busy: {
      title: "目前人數較多",
      body: "請稍等一下再試。",
      retry: { label: "再試一次", intent: "search" },
      home: true,
    },
    too_many_starts: {
      title: "請稍等一下",
      body: "短時間內無法多次開始。請稍等一下再試。",
      retry: { label: "再試一次", intent: "verify" },
      home: true,
    },
    connection: {
      title: "連線已中斷",
      body: "網路似乎不穩定。請在訊號較好的地方再試一次。",
      retry: { label: "再試一次", intent: "search" },
      home: true,
    },
    unknown: {
      title: "發生了一些問題",
      body: "發生問題，無法繼續。請稍等一下再試。",
      retry: { label: "再試一次", intent: "search" },
      home: true,
    },
  },
  es: {
    session: {
      title: "Empieza de nuevo",
      body: "No pudimos confirmar tu conexión. Lo sentimos: vuelve a completar la verificación para empezar.",
      retry: { label: "Empezar de nuevo", intent: "verify" },
      home: true,
    },
    replaced: {
      title: "Abierto en otra pestaña",
      body: `${BRANDING.name} funciona en una sola pestaña a la vez. Para usarlo en esta, empieza de nuevo.`,
      retry: { label: "Usar esta pestaña", intent: "takeover" },
      home: true,
    },
    outdated: {
      title: `${BRANDING.name} se ha actualizado`,
      body: "Vuelve a cargar la página para usar la nueva versión.",
      retry: { label: "Volver a cargar", intent: "reload" },
      home: false,
    },
    unavailable: {
      title: "Estamos en pausa",
      body: "El servicio no está disponible ahora mismo, por ejemplo por mantenimiento. Vuelve más tarde.",
      retry: null,
      home: true,
    },
    busy: {
      title: "Hay mucha gente ahora",
      body: "Espera un poco y vuelve a intentarlo.",
      retry: { label: "Reintentar", intent: "search" },
      home: true,
    },
    too_many_starts: {
      title: "Un momento",
      body: "No puedes empezar tantas veces en poco tiempo. Espera un poco y vuelve a intentarlo.",
      retry: { label: "Reintentar", intent: "verify" },
      home: true,
    },
    connection: {
      title: "Se perdió la conexión",
      body: "Tu conexión parece inestable. Vuelve a intentarlo donde tengas mejor señal.",
      retry: { label: "Reintentar", intent: "search" },
      home: true,
    },
    unknown: {
      title: "Algo salió mal",
      body: "Un problema nos impidió continuar. Espera un poco y vuelve a intentarlo.",
      retry: { label: "Reintentar", intent: "search" },
      home: true,
    },
  },
  fr: {
    session: {
      title: "Veuillez recommencer",
      body: "Nous n’avons pas pu confirmer votre connexion. Désolé : refaites la vérification pour commencer.",
      retry: { label: "Recommencer", intent: "verify" },
      home: true,
    },
    replaced: {
      title: "Ouvert dans un autre onglet",
      body: `${BRANDING.name} fonctionne dans un seul onglet à la fois. Pour l’utiliser dans celui-ci, recommencez.`,
      retry: { label: "Utiliser cet onglet", intent: "takeover" },
      home: true,
    },
    outdated: {
      title: `${BRANDING.name} a été mis à jour`,
      body: "Rechargez la page pour utiliser la nouvelle version.",
      retry: { label: "Recharger", intent: "reload" },
      home: false,
    },
    unavailable: {
      title: "Petite pause",
      body: "Le service est indisponible pour le moment, par exemple pour maintenance. Revenez plus tard.",
      retry: null,
      home: true,
    },
    busy: {
      title: "Il y a beaucoup de monde",
      body: "Patientez un peu et réessayez.",
      retry: { label: "Réessayer", intent: "search" },
      home: true,
    },
    too_many_starts: {
      title: "Un instant",
      body: "Vous ne pouvez pas commencer aussi souvent en peu de temps. Patientez un peu, puis réessayez.",
      retry: { label: "Réessayer", intent: "verify" },
      home: true,
    },
    connection: {
      title: "Connexion perdue",
      body: "Votre connexion semble instable. Réessayez avec un meilleur signal.",
      retry: { label: "Réessayer", intent: "search" },
      home: true,
    },
    unknown: {
      title: "Un problème est survenu",
      body: "Un problème nous a empêchés de continuer. Patientez un peu et réessayez.",
      retry: { label: "Réessayer", intent: "search" },
      home: true,
    },
  },
  th: {
    session: {
      title: "กรุณาเริ่มใหม่",
      body: "ไม่สามารถยืนยันการเชื่อมต่อของคุณได้ ขออภัย กรุณายืนยันตัวตนอีกครั้งเพื่อเริ่มต้น",
      retry: { label: "เริ่มใหม่", intent: "verify" },
      home: true,
    },
    replaced: {
      title: "เปิดอยู่ในแท็บอื่น",
      body: `${BRANDING.name} ใช้ได้ทีละแท็บ หากต้องการใช้ในแท็บนี้ กรุณาเริ่มใหม่`,
      retry: { label: "ใช้แท็บนี้", intent: "takeover" },
      home: true,
    },
    outdated: {
      title: `${BRANDING.name} อัปเดตแล้ว`,
      body: "กรุณาโหลดหน้านี้ใหม่เพื่อใช้เวอร์ชันล่าสุด",
      retry: { label: "โหลดใหม่", intent: "reload" },
      home: false,
    },
    unavailable: {
      title: "พักชั่วคราว",
      body: "ขณะนี้บริการไม่พร้อมใช้งาน เช่น อยู่ระหว่างการปรับปรุง กรุณากลับมาใหม่ภายหลัง",
      retry: null,
      home: true,
    },
    busy: {
      title: "ขณะนี้มีผู้ใช้จำนวนมาก",
      body: "กรุณารอสักครู่แล้วลองอีกครั้ง",
      retry: { label: "ลองอีกครั้ง", intent: "search" },
      home: true,
    },
    too_many_starts: {
      title: "รอสักครู่",
      body: "เริ่มบ่อยเกินไปในเวลาสั้น ๆ กรุณารอสักครู่แล้วลองอีกครั้ง",
      retry: { label: "ลองอีกครั้ง", intent: "verify" },
      home: true,
    },
    connection: {
      title: "การเชื่อมต่อขาดหาย",
      body: "การเชื่อมต่อของคุณดูไม่เสถียร กรุณาลองอีกครั้งในที่ที่สัญญาณดีกว่านี้",
      retry: { label: "ลองอีกครั้ง", intent: "search" },
      home: true,
    },
    unknown: {
      title: "เกิดข้อผิดพลาด",
      body: "เกิดปัญหาที่ทำให้ดำเนินการต่อไม่ได้ กรุณารอสักครู่แล้วลองอีกครั้ง",
      retry: { label: "ลองอีกครั้ง", intent: "search" },
      home: true,
    },
  },
};

export const ERROR_HOME_LABEL_I18N: Localized<string> = {
  ja: ERROR_HOME_LABEL,
  en: "Home",
  ko: "홈으로",
  "zh-Hans": "返回首页",
  "zh-Hant": "回到首頁",
  es: "Inicio",
  fr: "Accueil",
  th: "หน้าแรก",
};

export const ERROR_RETRY_COPY_I18N: Localized<Record<keyof typeof ERROR_RETRY_COPY, string>> = {
  ja: ERROR_RETRY_COPY,
  en: {
    wait: "You can try again after a short wait.",
    ready: "You can try again now.",
  },
  ko: {
    wait: "잠시 후 다시 시도할 수 있습니다.",
    ready: "이제 다시 시도할 수 있습니다.",
  },
  "zh-Hans": {
    wait: "稍等片刻后即可再试。",
    ready: "现在可以再试了。",
  },
  "zh-Hant": {
    wait: "稍等一下即可再試。",
    ready: "現在可以再試了。",
  },
  es: {
    wait: "Podrás reintentarlo dentro de un momento.",
    ready: "Ya puedes reintentarlo.",
  },
  fr: {
    wait: "Vous pourrez réessayer dans un instant.",
    ready: "Vous pouvez réessayer.",
  },
  th: {
    wait: "รอสักครู่แล้วลองอีกครั้งได้",
    ready: "ลองอีกครั้งได้แล้ว",
  },
};

/**
 * Local time from which a retry makes sense after an error that carried `retryAfterMs`
 * (`server_busy`, HTTP 429 with `Retry-After`). I-18 keeps `retryAvailable` false until then.
 */
export function retryReadyAt(receivedAt: number, retryAfterMs: number | undefined): number {
  return receivedAt + (retryAfterMs ?? 0);
}
