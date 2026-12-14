/**
 * Stateless, HMAC-signed anonymous session tokens (I-06, ADR-007 in docs/architecture.md).
 *
 * Token format (the cookie value): `v1.<sessionId>.<expiresAt>.<tag>`
 *
 * - `sessionId`: 32 bytes from the CSPRNG (`crypto.getRandomValues`), base64url (43 chars, 256 bits).
 * - `expiresAt`: epoch milliseconds, decimal.
 * - `tag`: HMAC-SHA-256 over `v1.<sessionId>.<expiresAt>` with `SESSION_SECRET`, base64url (43 chars).
 *
 * The tag is verified with `crypto.subtle.verify`, which compares in constant time. The `sessionId`
 * alone is not a credential (the tag needs the secret), so it can be used as the internal id that the
 * Worker forwards to the Coordinator DO. Never log or store the full token.
 *
 * This module only uses Web Crypto, so it runs in workerd and in Node (unit tests).
 */

const TOKEN_VERSION = "v1";
const SESSION_ID_BYTES = 32;
/** Minimum secret length: 32 characters (e.g. `openssl rand -base64 32` yields 44). */
export const SESSION_SECRET_MIN_LENGTH = 32;

const B64URL_256_BITS = "[A-Za-z0-9_-]{43}";
const TOKEN_PATTERN = new RegExp(
  `^${TOKEN_VERSION}\\.(${B64URL_256_BITS})\\.([1-9][0-9]{0,15})\\.(${B64URL_256_BITS})$`,
);

/** A verified session. `sessionId` is the internal, non-secret identifier. */
export interface Session {
  sessionId: string;
  expiresAt: number;
}

/** Thrown when `SESSION_SECRET` is missing or too short. Callers must fail closed (500). */
export class SessionSecretError extends Error {
  constructor() {
    super("SESSION_SECRET is missing or shorter than the minimum length");
    this.name = "SessionSecretError";
  }
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function importKey(secret: string | undefined): Promise<CryptoKey> {
  if (typeof secret !== "string" || secret.length < SESSION_SECRET_MIN_LENGTH) {
    throw new SessionSecretError();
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
    // One secret per isolate in practice (two during a rotation); never grow without bound.
    if (keyCache.size >= 4) keyCache.clear();
    keyCache.set(secret, key);
  }
  return key;
}

/**
 * Throws {@link SessionSecretError} unless `secret` can sign sessions. Call it before consuming anything
 * single-use (a Turnstile token) so a misconfiguration fails before the user's verification is spent.
 */
export async function assertSessionSecret(secret: string | undefined): Promise<void> {
  await importKey(secret);
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Issue a new session token that expires `ttlMs` after `now`. Throws {@link SessionSecretError}. */
export async function createSessionToken(
  secret: string | undefined,
  now: number,
  ttlMs: number,
): Promise<{ token: string; session: Session }> {
  const key = await importKey(secret);
  const sessionId = toBase64Url(crypto.getRandomValues(new Uint8Array(SESSION_ID_BYTES)));
  const expiresAt = now + ttlMs;
  const payload = `${TOKEN_VERSION}.${sessionId}.${expiresAt}`;
  const tag = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)),
  );
  return { token: `${payload}.${toBase64Url(tag)}`, session: { sessionId, expiresAt } };
}

/**
 * Verify a session token. Returns `null` for anything that is not a valid, unexpired token issued with
 * `secret`: malformed, tampered (bad tag), expired (`expiresAt <= now`) or implausibly far in the future
 * (`expiresAt > now + ttlMs`). Throws {@link SessionSecretError} if the secret is unusable.
 */
export async function verifySessionToken(
  secret: string | undefined,
  token: string,
  now: number,
  ttlMs: number,
): Promise<Session | null> {
  const key = await importKey(secret);
  const match = TOKEN_PATTERN.exec(token);
  if (!match) return null;
  const [, sessionId = "", expiresAtText = "", tagText = ""] = match;

  let tag: Uint8Array<ArrayBuffer>;
  try {
    tag = fromBase64Url(tagText);
  } catch {
    return null;
  }
  // Reject non-canonical encodings (different trailing bits, same bytes) so a token has one spelling.
  if (toBase64Url(tag) !== tagText) return null;
  const payload = `${TOKEN_VERSION}.${sessionId}.${expiresAtText}`;
  const valid = await crypto.subtle.verify("HMAC", key, tag, new TextEncoder().encode(payload));
  if (!valid) return null;

  const expiresAt = Number(expiresAtText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + ttlMs) return null;
  return { sessionId, expiresAt };
}
