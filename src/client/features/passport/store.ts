import { z } from "zod";
import { PASSPORT } from "../../../config/passport";
import { COUNTRY_CODES, type CountryCode } from "../../../shared/geo";
import { type PassportFlags, StampSchema, stampCountry } from "../../../shared/passport";

/**
 * The POP Passport collection on this device (PASS-02, docs/pop-passport-plan.md §5.1): the two settings
 * and the stamps, in `localStorage` under one versioned key. PASS-03 adds the nickname and the backup state
 * to the same key; PASS-04 shows it.
 *
 * - Settings: `collect` (use Passport) and `shareCountry` (let partners earn my connection country's stamp),
 *   both off by default and independent. They are sent with every `queue.join` and apply from the next one.
 * - Stamps: one signed token per country, exactly as the server sent it; a second stamp for the same country
 *   changes nothing. `unseen` lists the countries collected since the UI last showed them as new.
 *
 * Anyone can edit `localStorage`: what is stored here only changes what this browser displays. Only stamps
 * whose signature the server checks ever reach a backup (PASS-03). Never stored here: the recovery phrase,
 * any credential, a Passport id, a partner or a match.
 *
 * Corrupt or unknown data is dropped like the other preferences; storage that cannot be read or written
 * (private mode, quota) leaves the collection in memory for this page.
 */
export const PASSPORT_STORAGE_KEY = "chatpop.passport";

const CountrySchema = z.enum(COUNTRY_CODES);

const StoredPassportSchema = z.strictObject({
  v: z.literal(1),
  collect: z.boolean(),
  shareCountry: z.boolean(),
  stamps: z.record(z.string(), z.unknown()),
  unseen: z.array(z.unknown()),
});

export interface PassportState {
  readonly collect: boolean;
  readonly shareCountry: boolean;
  /** One stamp per collected country, as the server issued it. */
  readonly stamps: Readonly<Partial<Record<CountryCode, string>>>;
  /** Countries collected but not yet shown as new, oldest first. */
  readonly unseen: readonly CountryCode[];
}

export const EMPTY_PASSPORT: PassportState = Object.freeze({
  collect: false,
  shareCountry: false,
  stamps: Object.freeze({}),
  unseen: Object.freeze([]) as readonly CountryCode[],
});

/**
 * The stored collection, or the empty one. Stamps whose shape is wrong or whose key is not their own
 * country are dropped, and so are unseen countries without a stamp; the rest is kept.
 */
export function parsePassport(raw: string | null): PassportState {
  if (raw === null) return EMPTY_PASSPORT;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return EMPTY_PASSPORT;
  }
  const parsed = StoredPassportSchema.safeParse(json);
  if (!parsed.success) return EMPTY_PASSPORT;
  const stamps: Partial<Record<CountryCode, string>> = {};
  for (const [key, value] of Object.entries(parsed.data.stamps)) {
    const country = CountrySchema.safeParse(key);
    const stamp = StampSchema.safeParse(value);
    if (country.success && stamp.success && stampCountry(stamp.data) === country.data) {
      stamps[country.data] = stamp.data;
    }
  }
  const unseen: CountryCode[] = [];
  for (const value of parsed.data.unseen) {
    const country = CountrySchema.safeParse(value);
    if (country.success && stamps[country.data] !== undefined && !unseen.includes(country.data)) {
      unseen.push(country.data);
    }
  }
  return {
    collect: parsed.data.collect,
    shareCountry: parsed.data.shareCountry,
    stamps,
    unseen,
  };
}

function serialize(state: PassportState): string {
  return JSON.stringify({ v: 1, ...state });
}

let current: PassportState | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** The collection on this device (read from storage once per page, then kept in step). */
export function readPassport(): PassportState {
  if (current === null) {
    let raw: string | null = null;
    try {
      raw = storage()?.getItem(PASSPORT_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
    current = parsePassport(raw);
  }
  return current;
}

function commit(next: PassportState): void {
  current = next;
  try {
    storage()?.setItem(PASSPORT_STORAGE_KEY, serialize(next));
  } catch {
    // Not persisted; the collection still applies to this page.
  }
  for (const listener of listeners) listener();
}

/** Subscribe to changes (for `useSyncExternalStore`). Returns the unsubscribe function. */
export function subscribePassport(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Change the settings. They apply from the next `queue.join`. */
export function setPassportSettings(
  settings: Partial<Pick<PassportState, "collect" | "shareCountry">>,
): void {
  const state = readPassport();
  const next = { ...state, ...settings };
  if (next.collect === state.collect && next.shareCountry === state.shareCountry) return;
  commit(next);
}

/**
 * Keep a stamp the server sent. Returns its country when it is new on this device (it is then also
 * unseen), `null` for a duplicate or a malformed stamp (nothing is written then).
 */
export function addStamp(stamp: string): CountryCode | null {
  const country = StampSchema.safeParse(stamp).success ? stampCountry(stamp) : null;
  if (country === null) return null;
  const state = readPassport();
  if (state.stamps[country] !== undefined) return null;
  commit({
    ...state,
    stamps: { ...state.stamps, [country]: stamp },
    unseen: [...state.unseen, country],
  });
  return country;
}

/** The UI has shown these countries as new (all of them when omitted). */
export function markStampsSeen(countries?: readonly CountryCode[]): void {
  const state = readPassport();
  const unseen = countries ? state.unseen.filter((c) => !countries.includes(c)) : [];
  if (unseen.length === state.unseen.length) return;
  commit({ ...state, unseen });
}

/**
 * The flags for the next `queue.join`, or `undefined` when there is nothing to send: Passport is off in
 * this build, or both settings are off (the server's default).
 */
export function passportJoinFlags(
  state: PassportState = readPassport(),
  enabled: boolean = PASSPORT.enabled,
): PassportFlags | undefined {
  if (!enabled || (!state.collect && !state.shareCountry)) return undefined;
  return {
    ...(state.collect && { collect: true }),
    ...(state.shareCountry && { shareCountry: true }),
  };
}

/** @internal Test seam only: forget the in-memory copy so the next read comes from storage. */
export function resetPassportForTests(): void {
  current = null;
  listeners.clear();
}
