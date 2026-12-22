/**
 * Every key chatpop keeps in the browser's Web Storage (CLEAN-11), with the item of the privacy draft that
 * describes it (`src/client/features/legal/content.ts`, section 2). Each store takes its key from here, and
 * `tests/unit/client/browser-storage.test.ts` fails when a key is used without an entry or an entry has no matching
 * item in the privacy draft. Cookies are set by the server and checked in `tests/unit/client/legal.test.tsx`.
 */
export interface BrowserStorageEntry {
  readonly key: `chatpop.${string}`;
  readonly area: "localStorage" | "sessionStorage";
  /** The label that starts the privacy draft's item for it ("<label>: …"). */
  readonly policyItem: string;
}

export const BROWSER_STORAGE = {
  locale: { key: "chatpop.locale", area: "localStorage", policyItem: "表示言語" },
  landingDraft: {
    key: "chatpop.landingDraft",
    area: "sessionStorage",
    policyItem: "トップページの入力内容（一時保存）",
  },
  translation: { key: "chatpop.translation", area: "localStorage", policyItem: "翻訳の設定" },
  matchAlerts: {
    key: "chatpop.matchAlerts",
    area: "localStorage",
    policyItem: "相手が見つかったときのお知らせ",
  },
  theme: { key: "chatpop.theme", area: "localStorage", policyItem: "テーマ" },
  installHint: {
    key: "chatpop.installHint",
    area: "localStorage",
    policyItem: "ホーム画面に追加の案内",
  },
  passport: { key: "chatpop.passport", area: "localStorage", policyItem: "POP Passport（端末内）" },
} as const satisfies Record<string, BrowserStorageEntry>;
