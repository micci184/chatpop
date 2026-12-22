import { BROWSER_STORAGE } from "../../lib/browserStorage";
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

export function parseMatchAlertSettings(raw: string | null): MatchAlertSettings {
  if (raw === null) return OFF;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return OFF;
    const { v, sound, notify } = value as Record<string, unknown>;
    if (v !== 1) return OFF;
    return Object.freeze({ sound: sound === true, notify: notify === true });
  } catch {
    return OFF;
  }
}

let current: MatchAlertSettings | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

export function readMatchAlertSettings(): MatchAlertSettings {
  if (current === null) {
    let raw: string | null = null;
    try {
      raw = storage()?.getItem(MATCH_ALERT_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
    current = parseMatchAlertSettings(raw);
  }
  return current;
}

export function setMatchAlertSettings(change: Partial<MatchAlertSettings>): void {
  const next = Object.freeze({ ...readMatchAlertSettings(), ...change });
  current = next;
  try {
    storage()?.setItem(
      MATCH_ALERT_STORAGE_KEY,
      JSON.stringify({ v: 1, sound: next.sound, notify: next.notify }),
    );
  } catch {
    // Not persisted; the choice still applies to this page.
  }
  for (const listener of listeners) listener();
}

export function subscribeMatchAlertSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** @internal Test seam only: forget the in-memory copy so the next read comes from storage. */
export function resetMatchAlertSettingsForTests(): void {
  current = null;
}
