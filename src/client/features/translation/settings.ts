import { z } from "zod";
import { BROWSER_STORAGE } from "../../lib/browserStorage";
import { createDeviceSetting, jsonRecord } from "../../lib/deviceSetting";
/**
 * The two translation switches (TRANS-02, docs/translation-plan.md §4), both off by default and kept in
 * `localStorage` on this device only:
 *
 * - `allow`: "my messages may be machine-translated for my partner"; sent as `profile.allowTranslation` with the
 *   next `queue.join`, so it applies from the next chat.
 * - `receive`: "translate the messages I receive"; applies at once, and only to partners who allowed it.
 *
 * Corrupt or unknown data reads as both off; storage that cannot be used keeps the choice for this page.
 */
export const TRANSLATION_STORAGE_KEY = BROWSER_STORAGE.translation.key;

export interface TranslationSettings {
  readonly allow: boolean;
  readonly receive: boolean;
}

const OFF: TranslationSettings = Object.freeze({ allow: false, receive: false });

const setting = createDeviceSetting<TranslationSettings>({
  key: TRANSLATION_STORAGE_KEY,
  fallback: OFF,
  ...jsonRecord(
    z
      .object({
        v: z.literal(1),
        allow: z.boolean().catch(false),
        receive: z.boolean().catch(false),
      })
      .transform(({ allow, receive }): TranslationSettings => Object.freeze({ allow, receive })),
    ({ allow, receive }) => ({ v: 1, allow, receive }),
  ),
});

export const parseTranslationSettings = setting.parse;
export const readTranslationSettings = setting.read;
export const subscribeTranslationSettings = setting.subscribe;
/** The translation switches, for both the top page's dialog and the chat menu. */
export const useTranslationSettings = setting.useValue;
/** @internal Test seam only: forget the in-memory copy so the next read comes from storage. */
export const resetTranslationSettingsForTests = setting.resetForTests;

export function setTranslationSettings(change: Partial<TranslationSettings>): void {
  setting.set(Object.freeze({ ...setting.read(), ...change }));
}
