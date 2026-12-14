import { type CountryCode, isCountryCode } from "../../shared/geo";
import { STAMP_MAX_LENGTH, STAMP_PATTERN, STAMP_VERSION } from "../../shared/passport";
import { fromBase64Url, toBase64Url } from "../session/token";

/**
 * Signing and verifying POP Passport stamps (PASS-02, docs/pop-passport-plan.md §4). The format is in
 * `src/shared/passport`: `p1.<country>.<issuedAt>.<tag>`, the tag an HMAC-SHA-256 with the dedicated
 * `PASSPORT_STAMP_SECRET`, used for nothing else. Verification compares in constant time
 * (`crypto.subtle.verify`) and accepts any of the given keys, so a secret can be rotated (current first,
 * then the previous one). Web Crypto only: runs in workerd and in Node (unit tests).
 */

/** Minimum secret length, as for `SESSION_SECRET`: 32 characters (`openssl rand -base64 32` yields 44). */
export const STAMP_SECRET_MIN_LENGTH = 32;

/** Thrown when a stamp secret is missing or too short. Callers issue nothing (fail closed). */
export class StampSecretError extends Error {
  constructor() {
    super("PASSPORT_STAMP_SECRET is missing or shorter than the minimum length");
    this.name = "StampSecretError";
  }
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function importKey(secret: string | undefined): Promise<CryptoKey> {
  if (typeof secret !== "string" || secret.length < STAMP_SECRET_MIN_LENGTH) {
    throw new StampSecretError();
  }
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
    // Two secrets per isolate at most (during a rotation); never grow without bound.
    if (keyCache.size >= 4) keyCache.clear();
    keyCache.set(secret, key);
  }
  return key;
}

/** Sign a stamp for `country`, issued at `now`. Throws {@link StampSecretError}. */
export async function signStamp(
  secret: string | undefined,
  country: CountryCode,
  now: number,
): Promise<string> {
  const key = await importKey(secret);
  if (!isCountryCode(country)) throw new Error("not a stamp country");
  if (!Number.isSafeInteger(now) || now < 1) throw new Error("invalid issue time");
  const payload = `${STAMP_VERSION}.${country}.${now}`;
  const tag = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)),
  );
  return `${payload}.${toBase64Url(tag)}`;
}

/** A stamp whose signature checked out. */
export interface VerifiedStamp {
  readonly country: CountryCode;
  readonly issuedAt: number;
}

/**
 * Verify `stamp` against `secrets` (current first, then the previous one during a rotation). Returns
 * `null` for anything that is not a stamp signed with one of them: malformed, unknown country, tampered,
 * non-canonical tag or another key. Throws {@link StampSecretError} if the first (current) secret is
 * unusable; an unusable later secret is skipped.
 */
export async function verifyStamp(
  secrets: readonly (string | undefined)[],
  stamp: string,
): Promise<VerifiedStamp | null> {
  const [current, ...older] = secrets;
  const keys = [await importKey(current)];
  for (const secret of older) {
    try {
      keys.push(await importKey(secret));
    } catch (err) {
      if (!(err instanceof StampSecretError)) throw err;
    }
  }
  if (typeof stamp !== "string" || stamp.length > STAMP_MAX_LENGTH) return null;
  const match = STAMP_PATTERN.exec(stamp);
  if (!match) return null;
  const [, country = "", issuedAtText = "", tagText = ""] = match;
  if (!isCountryCode(country)) return null;
  let tag: Uint8Array<ArrayBuffer>;
  try {
    tag = fromBase64Url(tagText);
  } catch {
    return null;
  }
  // One spelling per stamp: different trailing bits decoding to the same bytes are refused.
  if (toBase64Url(tag) !== tagText) return null;
  const issuedAt = Number(issuedAtText);
  if (!Number.isSafeInteger(issuedAt)) return null;
  const payload = new TextEncoder().encode(`${STAMP_VERSION}.${country}.${issuedAtText}`);
  for (const key of keys) {
    if (await crypto.subtle.verify("HMAC", key, tag, payload)) return { country, issuedAt };
  }
  return null;
}
