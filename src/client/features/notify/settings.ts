import { z } from "zod";
import { BROWSER_STORAGE } from "../../lib/browserStorage";
import { createDeviceSetting, jsonRecord } from "../../lib/deviceSetting";
/**
 * The two match alerts (NOTIFY-01), both off by default and kept in `localStorage` on this device only:
 *
 * - `sound`: a short tone when a partner is found;
 * - `notify`: a browser notification when a partner is found while the page is hidden. Turning it on asks the
 *   browser's permission, only from that click.
 *
 * Corrupt or unknown data reads as both off; storage that cannot be used keeps the choice for this page.
 */
export const MATCH_ALERT_STORAGE_KEY = BROWSER_STORAGE.matchAlerts.key;

export interface MatchAlertSettings {
  readonly sound: boolean;
  readonly notify: boolean;
}

const OFF: MatchAlertSettings = Object.freeze({ sound: false, notify: false });

const setting = createDeviceSetting<MatchAlertSettings>({
  key: MATCH_ALERT_STORAGE_KEY,
  fallback: OFF,
  ...jsonRecord(
    z
      .object({
        v: z.literal(1),
        sound: z.boolean().catch(false),
        notify: z.boolean().catch(false),
      })
      .transform(({ sound, notify }): MatchAlertSettings => Object.freeze({ sound, notify })),
    ({ sound, notify }) => ({ v: 1, sound, notify }),
  ),
});

export const parseMatchAlertSettings = setting.parse;
export const readMatchAlertSettings = setting.read;
export const subscribeMatchAlertSettings = setting.subscribe;
export const useMatchAlertSettings = setting.useValue;
/** @internal Test seam only: forget the in-memory copy so the next read comes from storage. */
export const resetMatchAlertSettingsForTests = setting.resetForTests;

export function setMatchAlertSettings(change: Partial<MatchAlertSettings>): void {
  setting.set(Object.freeze({ ...setting.read(), ...change }));
}
