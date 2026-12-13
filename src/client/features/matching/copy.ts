import { BRANDING } from "../../../config/branding";
import { OPENING_HOURS } from "../../../config/opening-hours";
import type { KnownLocale, Locale, Localized } from "../../i18n/locale";
import { HOURS_COPY_I18N } from "../hours/copy";
import { currentWindow, formatClock } from "../hours/format";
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

/**
 * The waiting screen after a search was refused outside the opening hours (HOURS-01): the daily window
 * in the visitor's local time. No retry: searching again before it opens is refused again.
 */
function closedCopy(locale: KnownLocale): ErrorCopy {
  const copy = HOURS_COPY_I18N[locale];
  const window = currentWindow(OPENING_HOURS, Date.now());
  return {
    title: copy.closedTitle,
    body:
      window === null
        ? copy.closedBodyUnknown
        : copy.closedBody(
            formatClock(window.opensAt, locale),
            formatClock(window.closesAt, locale),
          ),
    retry: null,
    home: true,
  };
}

export const ERROR_COPY: Record<MatchingErrorKind, ErrorCopy> = {
  closed: closedCopy("ja"),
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
  closed: closedCopy("en"),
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

export const ERROR_COPY_KO: Record<MatchingErrorKind, ErrorCopy> = {
  closed: closedCopy("ko"),
  busy: {
    title: "지금은 사용자가 많습니다",
    body: "잠시 후 다시 시도해 주세요.",
    retry: { label: "다시 찾기", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "잠시만 기다려 주세요",
    body: "짧은 시간에 여러 번 찾을 수 없습니다. 잠시 후 다시 시도해 주세요.",
    retry: { label: "다시 찾기", intent: "search" },
    home: true,
  },
  session: {
    title: "다시 시작해 주세요",
    body: "연결 유효 기간이 만료되었습니다. 번거로우시겠지만 처음부터 다시 시작해 주세요.",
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
  connection: {
    title: "연결이 끊겼습니다",
    body: "연결이 불안정한 것 같습니다. 다시 찾아보세요.",
    retry: { label: "다시 찾기", intent: "search" },
    home: true,
  },
  failed: {
    title: "문제가 발생했습니다",
    body: "상대를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.",
    retry: { label: "다시 찾기", intent: "search" },
    home: true,
  },
};

export const ERROR_COPY_ZH_HANS: Record<MatchingErrorKind, ErrorCopy> = {
  closed: closedCopy("zh-Hans"),
  busy: {
    title: "当前人数较多",
    body: "请稍等片刻后再试。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "请稍等一下",
    body: "短时间内无法多次寻找。请稍等片刻后再试。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
  session: {
    title: "请重新开始",
    body: "连接已过期。抱歉，请从头开始。",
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
  connection: {
    title: "连接已断开",
    body: "网络似乎不稳定。请再找一次。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
  failed: {
    title: "出了点问题",
    body: "没能找到聊天对象。请稍等片刻后再试。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
};

export const ERROR_COPY_ZH_HANT: Record<MatchingErrorKind, ErrorCopy> = {
  closed: closedCopy("zh-Hant"),
  busy: {
    title: "目前人數較多",
    body: "請稍等一下再試。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "請稍等一下",
    body: "短時間內無法多次尋找。請稍等一下再試。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
  session: {
    title: "請重新開始",
    body: "連線已過期。抱歉，請從頭開始。",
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
  connection: {
    title: "連線已中斷",
    body: "網路似乎不穩定。請再找一次。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
  failed: {
    title: "發生了一些問題",
    body: "沒能找到聊天對象。請稍等一下再試。",
    retry: { label: "再找一次", intent: "search" },
    home: true,
  },
};

export const ERROR_COPY_ES: Record<MatchingErrorKind, ErrorCopy> = {
  closed: closedCopy("es"),
  busy: {
    title: "Hay mucha gente ahora",
    body: "Espera un poco y vuelve a intentarlo.",
    retry: { label: "Buscar de nuevo", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "Un momento",
    body: "No puedes buscar tantas veces en poco tiempo. Espera un poco y vuelve a intentarlo.",
    retry: { label: "Buscar de nuevo", intent: "search" },
    home: true,
  },
  session: {
    title: "Empieza de nuevo",
    body: "Tu conexión ha caducado. Lo sentimos: vuelve a empezar.",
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
  connection: {
    title: "Se perdió la conexión",
    body: "Tu conexión parece inestable. Vuelve a buscar.",
    retry: { label: "Buscar de nuevo", intent: "search" },
    home: true,
  },
  failed: {
    title: "Algo salió mal",
    body: "No pudimos encontrar a nadie. Espera un poco y vuelve a intentarlo.",
    retry: { label: "Buscar de nuevo", intent: "search" },
    home: true,
  },
};

export const ERROR_COPY_FR: Record<MatchingErrorKind, ErrorCopy> = {
  closed: closedCopy("fr"),
  busy: {
    title: "Il y a beaucoup de monde",
    body: "Patientez un peu et réessayez.",
    retry: { label: "Chercher à nouveau", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "Un instant",
    body: "Vous ne pouvez pas chercher aussi souvent en peu de temps. Patientez un peu, puis réessayez.",
    retry: { label: "Chercher à nouveau", intent: "search" },
    home: true,
  },
  session: {
    title: "Veuillez recommencer",
    body: "Votre connexion a expiré. Désolé, veuillez recommencer.",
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
  connection: {
    title: "Connexion perdue",
    body: "Votre connexion semble instable. Relancez la recherche.",
    retry: { label: "Chercher à nouveau", intent: "search" },
    home: true,
  },
  failed: {
    title: "Un problème est survenu",
    body: "Nous n’avons trouvé personne. Patientez un peu et réessayez.",
    retry: { label: "Chercher à nouveau", intent: "search" },
    home: true,
  },
};

export const ERROR_COPY_TH: Record<MatchingErrorKind, ErrorCopy> = {
  closed: closedCopy("th"),
  busy: {
    title: "ขณะนี้มีผู้ใช้จำนวนมาก",
    body: "กรุณารอสักครู่แล้วลองอีกครั้ง",
    retry: { label: "หาอีกครั้ง", intent: "search" },
    home: true,
  },
  rate_limited: {
    title: "รอสักครู่",
    body: "หาบ่อยเกินไปในเวลาสั้น ๆ กรุณารอสักครู่แล้วลองอีกครั้ง",
    retry: { label: "หาอีกครั้ง", intent: "search" },
    home: true,
  },
  session: {
    title: "กรุณาเริ่มใหม่",
    body: "การเชื่อมต่อของคุณหมดอายุแล้ว ขออภัย กรุณาเริ่มใหม่",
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
  connection: {
    title: "การเชื่อมต่อขาดหาย",
    body: "การเชื่อมต่อของคุณดูไม่เสถียร ลองหาอีกครั้ง",
    retry: { label: "หาอีกครั้ง", intent: "search" },
    home: true,
  },
  failed: {
    title: "เกิดข้อผิดพลาด",
    body: "หาคู่สนทนาไม่พบ กรุณารอสักครู่แล้วลองอีกครั้ง",
    retry: { label: "หาอีกครั้ง", intent: "search" },
    home: true,
  },
};

export const ERROR_COPY_I18N: Localized<Record<MatchingErrorKind, ErrorCopy>> = {
  ja: ERROR_COPY,
  en: ERROR_COPY_EN,
  ko: ERROR_COPY_KO,
  "zh-Hans": ERROR_COPY_ZH_HANS,
  "zh-Hant": ERROR_COPY_ZH_HANT,
  es: ERROR_COPY_ES,
  fr: ERROR_COPY_FR,
  th: ERROR_COPY_TH,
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
  ko: {
    title: "누군가를 찾고 있어요",
    body: "상대를 찾으면 바로 채팅이 시작됩니다.",
    cancel: "취소",
    cancelling: "취소하는 중…",
  },
  "zh-Hans": {
    title: "正在寻找聊天对象…",
    body: "找到后聊天会立即开始。",
    cancel: "取消",
    cancelling: "正在取消…",
  },
  "zh-Hant": {
    title: "正在尋找聊天對象…",
    body: "找到後聊天會立即開始。",
    cancel: "取消",
    cancelling: "正在取消…",
  },
  es: {
    title: "Buscando a alguien…",
    body: "En cuanto aparezca alguien, el chat empezará.",
    cancel: "Cancelar",
    cancelling: "Cancelando…",
  },
  fr: {
    title: "Recherche de quelqu’un…",
    body: "Dès que quelqu’un est trouvé, la discussion commence.",
    cancel: "Annuler",
    cancelling: "Annulation…",
  },
  th: {
    title: "กำลังหาคู่สนทนา…",
    body: "เมื่อพบแล้ว การแชตจะเริ่มทันที",
    cancel: "ยกเลิก",
    cancelling: "กำลังยกเลิก…",
  },
};

export const CANCELLED_COPY_I18N: Localized<TitleBody> = {
  ja: CANCELLED_COPY,
  en: { title: "Search stopped", body: "Come back whenever you feel like talking." },
  ko: { title: "찾기를 그만두었습니다", body: "또 이야기하고 싶을 때 언제든지 오세요." },
  "zh-Hans": { title: "已停止寻找", body: "想聊天的时候随时再来。" },
  "zh-Hant": { title: "已停止尋找", body: "想聊天的時候隨時再來。" },
  es: { title: "Búsqueda detenida", body: "Vuelve cuando te apetezca hablar." },
  fr: { title: "Recherche arrêtée", body: "Revenez quand vous voulez." },
  th: { title: "หยุดหาแล้ว", body: "อยากคุยเมื่อไรก็กลับมาได้เสมอ" },
};

export const EXPIRED_COPY_I18N: Localized<TitleBody> = {
  ja: EXPIRED_COPY,
  en: { title: "No one was found this time", body: "Please try searching again a bit later." },
  ko: { title: "이번에는 상대를 찾지 못했습니다", body: "잠시 후 다시 찾아보세요." },
  "zh-Hans": { title: "这次没有找到聊天对象", body: "请稍后再找一次。" },
  "zh-Hant": { title: "這次沒有找到聊天對象", body: "請稍後再找一次。" },
  es: { title: "Esta vez no encontramos a nadie", body: "Vuelve a buscar un poco más tarde." },
  fr: { title: "Personne n’a été trouvé cette fois", body: "Réessayez un peu plus tard." },
  th: { title: "ครั้งนี้หาคู่สนทนาไม่พบ", body: "ลองหาใหม่อีกครั้งในภายหลัง" },
};

export const MATCHED_COPY_I18N: Localized<TitleBody> = {
  ja: MATCHED_COPY,
  en: { title: "Found someone", body: "Starting the chat." },
  ko: { title: "상대를 찾았습니다", body: "채팅을 시작합니다." },
  "zh-Hans": { title: "找到聊天对象了", body: "即将开始聊天。" },
  "zh-Hant": { title: "找到聊天對象了", body: "即將開始聊天。" },
  es: { title: "Encontramos a alguien", body: "Empezando el chat." },
  fr: { title: "Quelqu’un a été trouvé", body: "La discussion commence." },
  th: { title: "พบคู่สนทนาแล้ว", body: "กำลังเริ่มแชต" },
};

export const RETRY_LABEL_I18N: Localized<string> = {
  ja: RETRY_LABEL,
  en: "Search again",
  ko: "다시 찾기",
  "zh-Hans": "再找一次",
  "zh-Hant": "再找一次",
  es: "Buscar de nuevo",
  fr: "Chercher à nouveau",
  th: "หาอีกครั้ง",
};
export const HOME_LABEL_I18N: Localized<string> = {
  ja: HOME_LABEL,
  en: "Home",
  ko: "홈으로",
  "zh-Hans": "返回首页",
  "zh-Hant": "回到首頁",
  es: "Inicio",
  fr: "Accueil",
  th: "หน้าแรก",
};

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
      // Japanese and Chinese join sentences with a full-width full stop, without a space; Thai with a
      // space and no full stop.
      if (locale === "ja" || locale === "zh-Hans" || locale === "zh-Hant") {
        return `${copy.title}。${copy.body}`;
      }
      return locale === "th" ? `${copy.title} ${copy.body}` : `${copy.title}. ${copy.body}`;
    }
    case "error":
      return ERROR_COPY_I18N[locale][state.kind].title;
  }
}
