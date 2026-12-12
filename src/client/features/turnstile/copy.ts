import type { Localized } from "../../i18n/locale";

/** Plain-language wording for the human check on the start flow (I-19). */
export const VERIFICATION_COPY = {
  groupLabel: "ロボットではないことの確認",
  checking: "ロボットではないことを確認しています。チェックが表示されたら完了してください。",
  creating: "確認できました。準備しています…",
  rejected: "確認できませんでした。もう一度お試しください。",
  expired: "確認の有効期限が切れました。もう一度お試しください。",
  timeout: "確認の時間切れになりました。もう一度お試しください。",
  widgetError: "確認を完了できませんでした。少し時間をおいて、もう一度お試しください。",
  busy: "ただいま混み合っています。少し時間をおいてお試しください。",
  /** 503: emergency stop (I-20) or the verification service being down; not the user's fault. */
  maintenance: "ただいまご利用いただけません。時間をおいてお試しください。",
  failed: "接続できませんでした。もう一度お試しください。",
  unavailable: "現在、確認を開始できません。時間をおいてお試しください。",
  retry: "もう一度試す",
} as const;

export const VERIFICATION_COPY_I18N: Localized<Record<keyof typeof VERIFICATION_COPY, string>> = {
  ja: VERIFICATION_COPY,
  en: {
    groupLabel: "Confirming you're not a robot",
    checking: "Checking that you're not a robot. If a checkbox appears, please complete it.",
    creating: "Confirmed. Getting ready…",
    rejected: "We couldn't confirm. Please try again.",
    expired: "The check expired. Please try again.",
    timeout: "The check timed out. Please try again.",
    widgetError: "The check couldn't be completed. Please wait a little and try again.",
    busy: "It's busy right now. Please wait a little and try again.",
    maintenance: "Not available right now. Please try again later.",
    failed: "Couldn't connect. Please try again.",
    unavailable: "The check can't start right now. Please try again later.",
    retry: "Try again",
  },
};
