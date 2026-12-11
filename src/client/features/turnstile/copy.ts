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
