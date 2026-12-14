import { RECOVERY_PHRASE_ALPHABET, RECOVERY_PHRASE_LENGTH } from "../../shared/passport";
import { toBase64Url } from "../session/token";

/**
 * Credentials of a Passport backup (PASS-03, docs/pop-passport-plan.md §6). All from the CSPRNG.
 *
 * - Recovery phrase: 26 Crockford base32 characters, 130 bits. Shown once; the server keeps its SHA-256.
 * - Sync token: 256 bits, base64url, sent only in the `__Host-chatpop_passport` cookie; the server keeps its
 *   SHA-256.
 * - Passport id: 128 bits, hex. Server-side only; no response, cookie or log ever carries it.
 *
 * Both credentials are long random values, so an unsalted SHA-256 is enough: there is nothing to brute-force
 * from a hash that is cheaper than guessing the value itself (no password KDF needed).
 */

export function newRecoveryPhrase(): string {
  // 256 is a multiple of 32, so `byte & 31` is uniform.
  const bytes = crypto.getRandomValues(new Uint8Array(RECOVERY_PHRASE_LENGTH));
  let phrase = "";
  for (const byte of bytes) phrase += RECOVERY_PHRASE_ALPHABET[byte & 31];
  return phrase;
}

export function newSyncToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** Shape of a sync token as read from a cookie (43 base64url characters). */
export const SYNC_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function newPassportId(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(16)));
}

/** SHA-256 of a credential, hex. Only this is stored. */
export async function credentialHash(value: string): Promise<string> {
  return toHex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
  );
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}
