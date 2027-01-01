import { useSyncExternalStore } from "react";
import type { z } from "zod";

/**
 * One setting kept in `localStorage` on this device only (CLEAN-05): the single implementation behind the
 * match alerts, translation switches, theme choice, install hint and POP Passport stores.
 *
 * - Read once per page, then kept in memory; a change made in another tab (the `storage` event) replaces it.
 * - Corrupt, unknown or unreadable data reads as the fallback; nothing is thrown.
 * - Storage that cannot be used (private mode, quota, blocked) keeps the value for this page only.
 *
 * Keys come from `BROWSER_STORAGE` (`./browserStorage`), which the privacy-policy test checks.
 */
export interface DeviceSetting<T> {
  readonly key: string;
  /** The stored text as this setting reads it (`null`: nothing stored). Never throws. */
  parse(raw: string | null): T;
  /** The current value (for `useSyncExternalStore`). */
  read(): T;
  /** Keeps a new value on this device and tells the subscribers. */
  set(value: T): void;
  /** Forgets the stored value: back to the fallback, and the key is removed. */
  clear(): void;
  /** Called after every change, in this tab or another. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** React hook for the current value. */
  useValue(): T;
  /** @internal Test seam only: forget the in-memory copy so the next read comes from storage. */
  resetForTests(): void;
}

export interface DeviceSettingOptions<T> {
  readonly key: string;
  /** The value when nothing valid is stored. */
  readonly fallback: T;
  /** Reads the stored text; may throw, which reads as the fallback. */
  readonly decode: (raw: string) => T;
  /** The text to store. */
  readonly encode: (value: T) => string;
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

export function createDeviceSetting<T>(options: DeviceSettingOptions<T>): DeviceSetting<T> {
  const { key, fallback, decode, encode } = options;
  let current: { value: T } | null = null;
  const listeners = new Set<() => void>();

  const parse = (raw: string | null): T => {
    if (raw === null) return fallback;
    try {
      return decode(raw);
    } catch {
      return fallback;
    }
  };

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  const read = (): T => {
    if (current === null) {
      let raw: string | null = null;
      try {
        raw = storage()?.getItem(key) ?? null;
      } catch {
        raw = null;
      }
      current = { value: parse(raw) };
    }
    return current.value;
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  globalThis.addEventListener?.("storage", (event: StorageEvent) => {
    // Another tab changed this key (or cleared the whole storage, `key` null).
    if (event.key !== null && event.key !== key) return;
    if (event.storageArea && event.storageArea !== storage()) return;
    current = { value: event.key === null ? fallback : parse(event.newValue) };
    notify();
  });

  return {
    key,
    parse,
    read,
    set(value) {
      current = { value };
      try {
        storage()?.setItem(key, encode(value));
      } catch {
        // Not persisted; the value still applies to this page.
      }
      notify();
    },
    clear() {
      current = { value: fallback };
      try {
        storage()?.removeItem(key);
      } catch {
        // Not removed; the fallback still applies to this page.
      }
      notify();
    },
    subscribe,
    useValue() {
      return useSyncExternalStore(subscribe, read, read);
    },
    resetForTests() {
      current = null;
    },
  };
}

/**
 * The usual stored form: a JSON record `{ v: 1, … }` checked by `schema`. `schema` describes the record and
 * turns it into the value; `toRecord` turns the value back into the record (with its `v`).
 */
export function jsonRecord<T>(
  schema: z.ZodType<T>,
  toRecord: (value: T) => Record<string, unknown>,
): Pick<DeviceSettingOptions<T>, "decode" | "encode"> {
  return {
    decode: (raw) => schema.parse(JSON.parse(raw)),
    encode: (value) => JSON.stringify(toRecord(value)),
  };
}
