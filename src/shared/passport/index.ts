import { z } from "zod";
import { type CountryCode, isCountryCode } from "../geo";

/**
 * POP Passport stamps (PASS-02, docs/pop-passport-plan.md §4): the wire and storage format, shared by the
 * server (which signs and verifies them, `src/server/passport/stamp.ts`) and the SPA (which only stores them
 * and reads the country to show it).
 *
 * Format: `p1.<country>.<issuedAt>.<tag>`
 *
 * - `p1`: format version.
 * - `country`: the ISO 3166-1 alpha-2 code of the stamp, one of the generated dataset (`isCountryCode`).
 * - `issuedAt`: epoch milliseconds, decimal.
 * - `tag`: HMAC-SHA-256 over `p1.<country>.<issuedAt>` with the Worker's `PASSPORT_STAMP_SECRET`, base64url
 *   (43 characters).
 *
 * Nothing else is in a stamp: no session, match, partner or Passport identifier. A stamp is a bearer token
 * (operator decision Q3): whoever holds it can back it up. Only the server can make or check one.
 */
export const STAMP_VERSION = "p1";

/** Longest possible stamp: `p1.` + 2 + `.` + 16 + `.` + 43. */
export const STAMP_MAX_LENGTH = 66;

export const STAMP_PATTERN = /^p1\.([A-Z]{2})\.([1-9][0-9]{0,15})\.([A-Za-z0-9_-]{43})$/;

/** A stamp as received from the server or read back from storage: the shape only, not the signature. */
export const StampSchema = z
  .string()
  .max(STAMP_MAX_LENGTH)
  .regex(STAMP_PATTERN)
  .refine((stamp) => stampCountry(stamp) !== null, "unknown country");

export type Stamp = z.infer<typeof StampSchema>;

/** The country a well-formed stamp names, or `null` if `stamp` is not one. Does not check the signature. */
export function stampCountry(stamp: string): CountryCode | null {
  if (stamp.length > STAMP_MAX_LENGTH) return null;
  const country = STAMP_PATTERN.exec(stamp)?.[1];
  return isCountryCode(country) ? country : null;
}

/**
 * The Passport flags a client sends with each `queue.join` (protocol §5). Both default to `false`:
 *
 * - `collect`: this user collects stamps (uses Passport).
 * - `shareCountry`: this user lets the partner earn the stamp of the user's connection country.
 *
 * They are independent, and neither is needed to chat.
 */
export const PassportFlagsSchema = z.strictObject({
  collect: z.boolean().optional(),
  shareCountry: z.boolean().optional(),
});

export type PassportFlags = z.infer<typeof PassportFlagsSchema>;

/**
 * Recovery phrase of a backup (PASS-03, plan §6, Q4): 26 characters of Crockford base32 (130 random bits).
 * Shown in groups (`formatRecoveryPhrase`); on input, case, spaces and hyphens are ignored, and the
 * look-alike letters Crockford allows are read as digits (`I`, `L` → `1`, `O` → `0`). `U` is not part of
 * the alphabet.
 */
export const RECOVERY_PHRASE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const RECOVERY_PHRASE_LENGTH = 26;
/** Longest input accepted before normalising (the phrase plus generous separators). */
export const RECOVERY_PHRASE_INPUT_MAX_LENGTH = 64;
const RECOVERY_PHRASE_GROUP = 4;

const CROCKFORD_ALIASES: Readonly<Record<string, string>> = { I: "1", L: "1", O: "0" };

/** The canonical phrase from what a user typed, or `null` if it cannot be one. */
export function normalizeRecoveryPhrase(input: string): string | null {
  if (input.length > RECOVERY_PHRASE_INPUT_MAX_LENGTH) return null;
  let out = "";
  for (const raw of input.toUpperCase()) {
    if (raw === " " || raw === "-" || raw === "\t" || raw === "\n") continue;
    const char = CROCKFORD_ALIASES[raw] ?? raw;
    if (!RECOVERY_PHRASE_ALPHABET.includes(char)) return null;
    out += char;
  }
  return out.length === RECOVERY_PHRASE_LENGTH ? out : null;
}

/** The phrase in groups of four for display and copying: `ABCD-EFGH-…-YZ`. */
export function formatRecoveryPhrase(phrase: string): string {
  const groups: string[] = [];
  for (let i = 0; i < phrase.length; i += RECOVERY_PHRASE_GROUP) {
    groups.push(phrase.slice(i, i + RECOVERY_PHRASE_GROUP));
  }
  return groups.join("-");
}
