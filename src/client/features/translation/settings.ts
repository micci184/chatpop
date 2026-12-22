import { BROWSER_STORAGE } from "../../lib/browserStorage";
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

export function parseTranslationSettings(raw: string | null): TranslationSettings {
  if (raw === null) return OFF;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return OFF;
    const { v, allow, receive } = value as Record<string, unknown>;
    if (v !== 1) return OFF;
    return Object.freeze({ allow: allow === true, receive: receive === true });
  } catch {
    return OFF;
  }
}

let current: TranslationSettings | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

export function readTranslationSettings(): TranslationSettings {
  if (current === null) {
    let raw: string | null = null;
    try {
      raw = storage()?.getItem(TRANSLATION_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
    current = parseTranslationSettings(raw);
  }
  return current;
}

export function setTranslationSettings(change: Partial<TranslationSettings>): void {
  const next = Object.freeze({ ...readTranslationSettings(), ...change });
  current = next;
  try {
    storage()?.setItem(
      TRANSLATION_STORAGE_KEY,
      JSON.stringify({ v: 1, allow: next.allow, receive: next.receive }),
    );
  } catch {
    // Not persisted; the choice still applies to this page.
  }
  for (const listener of listeners) listener();
}

export function subscribeTranslationSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** @internal Test seam only: forget the in-memory copy so the next read comes from storage. */
export function resetTranslationSettingsForTests(): void {
  current = null;
  listeners.clear();
}
