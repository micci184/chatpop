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
