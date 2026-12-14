import { describe, expect, it } from "vitest";
import { definePassport, PASSPORT } from "../../src/config/passport";
import coordinatorSource from "../../src/server/durable-objects/matching-coordinator.ts?raw";
import { readPassportCookie, serializePassportCookie } from "../../src/server/passport/cookie";
import {
  credentialHash,
  newPassportId,
  newRecoveryPhrase,
  newSyncToken,
  SYNC_TOKEN_PATTERN,
} from "../../src/server/passport/credentials";
import passportRouteSource from "../../src/server/routes/passport.ts?raw";
import sessionRouteSource from "../../src/server/routes/session.ts?raw";
import websocketRouteSource from "../../src/server/routes/websocket.ts?raw";
import { readSessionCookie } from "../../src/server/session/cookie";
import {
  formatRecoveryPhrase,
  normalizeRecoveryPhrase,
  RECOVERY_PHRASE_ALPHABET,
  RECOVERY_PHRASE_LENGTH,
} from "../../src/shared/passport";
import {
  PassportCreateRequestSchema,
  PassportRestoreRequestSchema,
  PassportUpdateRequestSchema,
} from "../../src/shared/schemas";

// The Passport backup's credentials, phrase format, schemas and limits (PASS-03).

describe("recovery phrase", () => {
  it("is 26 Crockford base32 characters (130 bits) from the CSPRNG", () => {
    expect(RECOVERY_PHRASE_ALPHABET).toHaveLength(32);
    expect(new Set(RECOVERY_PHRASE_ALPHABET).size).toBe(32);
    expect(RECOVERY_PHRASE_ALPHABET).not.toMatch(/[ILOU]/);
    const seen = new Set<string>();
    const used = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const phrase = newRecoveryPhrase();
      expect(phrase).toHaveLength(RECOVERY_PHRASE_LENGTH);
      for (const ch of phrase) {
        expect(RECOVERY_PHRASE_ALPHABET).toContain(ch);
        used.add(ch);
      }
      seen.add(phrase);
    }
    expect(seen.size).toBe(200);
    expect(used.size).toBe(32);
  });

  it("is shown in groups and read back whatever the case, spaces, hyphens or look-alikes", () => {
    const phrase = "0123456789ABCDEFGHJKMNPQRS";
    expect(formatRecoveryPhrase(phrase)).toBe("0123-4567-89AB-CDEF-GHJK-MNPQ-RS");
    expect(normalizeRecoveryPhrase(formatRecoveryPhrase(phrase))).toBe(phrase);
    expect(normalizeRecoveryPhrase(" 0123 4567-89ab-cdef ghjk mnpq rs ")).toBe(phrase);
    expect(normalizeRecoveryPhrase("O123-4567-89AB-CDEF-GHJK-MNPQ-RS")).toBe(phrase);
    expect(normalizeRecoveryPhrase("01i3456789ABCDEFGHJKMNPQRS")).toBe(
      "0113456789ABCDEFGHJKMNPQRS",
    );
    expect(normalizeRecoveryPhrase("01L3456789ABCDEFGHJKMNPQRS")).toBe(
      "0113456789ABCDEFGHJKMNPQRS",
    );
  });

  it("refuses anything that cannot be a phrase", () => {
    for (const input of [
      "",
      "0123456789ABCDEFGHJKMNPQR",
      "0123456789ABCDEFGHJKMNPQRST",
      "0123456789ABCDEFGHJKMNPQRU",
      "0123456789ABCDEFGHJKMNPQR!",
      `${"0".repeat(26)}${" ".repeat(40)}`,
      "０123456789ABCDEFGHJKMNPQRS",
    ]) {
      expect(normalizeRecoveryPhrase(input)).toBeNull();
    }
  });
});

describe("credentials", () => {
  it("generates a 256-bit sync token, a 128-bit id and stores only SHA-256 hashes", async () => {
    const token = newSyncToken();
    expect(token).toMatch(SYNC_TOKEN_PATTERN);
    expect(newSyncToken()).not.toBe(token);
    expect(newPassportId()).toMatch(/^[0-9a-f]{32}$/);
    const hash = await credentialHash(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
    expect(await credentialHash(token)).toBe(hash);
  });

  it("uses its own __Host- cookie, separate from the chat session cookie", () => {
    const token = newSyncToken();
    const header = serializePassportCookie(token);
    expect(header).toBe(
      `__Host-chatpop_passport=${token}; Max-Age=${PASSPORT.backup.syncTokenTtlMs / 1000}; Path=/; Secure; HttpOnly; SameSite=Strict`,
    );
    const cookies = `__Host-chatpop_session=abc; __Host-chatpop_passport=${token}`;
    expect(readPassportCookie(cookies)).toBe(token);
    expect(readSessionCookie(cookies)).toBe("abc");
    expect(readPassportCookie(`__Host-chatpop_passport=a; __Host-chatpop_passport=b`)).toBeNull();
    expect(readPassportCookie("__Host-chatpop_session=abc")).toBeNull();
  });

  it("is never read on the chat path, and the Passport routes never read the session cookie", () => {
    for (const source of [sessionRouteSource, websocketRouteSource]) {
      expect(source).not.toMatch(/passport\/cookie|PASSPORT_COOKIE|PASSPORT_DB/);
    }
    expect(passportRouteSource).not.toMatch(/readSessionCookie|requireSession|SESSION_COOKIE/);
    expect(coordinatorSource).not.toMatch(/PASSPORT_DB|backup-store/);
  });
});

describe("request schemas", () => {
  const stamp = `p1.JP.1765000000000.${"A".repeat(43)}`;

  it("accept only known fields and never a Passport id", () => {
    expect(
      PassportCreateRequestSchema.safeParse({ turnstileToken: "t", stamps: [stamp] }).success,
    ).toBe(true);
    expect(
      PassportCreateRequestSchema.safeParse({ turnstileToken: "t", stamps: [], id: "x" }).success,
    ).toBe(false);
    expect(PassportUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(PassportUpdateRequestSchema.safeParse({ nickname: null }).success).toBe(true);
    expect(PassportUpdateRequestSchema.safeParse({ passportId: "x", nickname: null }).success).toBe(
      false,
    );
    expect(
      PassportRestoreRequestSchema.safeParse({
        turnstileToken: "t",
        phrase: "x".repeat(65),
        stamps: [],
      }).success,
    ).toBe(false);
  });

  it("bound the stamp list to one per country", () => {
    const many = Array.from({ length: 300 }, () => stamp);
    expect(PassportUpdateRequestSchema.safeParse({ stamps: many }).success).toBe(false);
  });
});

describe("PASSPORT.backup limits", () => {
  it("are the operator's decisions (Q5: 180 days, Q6: 24 months)", () => {
    expect(PASSPORT.backup.syncTokenTtlMs).toBe(180 * 24 * 60 * 60_000);
    expect(PASSPORT.backup.retentionMs).toBe(730 * 24 * 60 * 60_000);
    expect(Object.isFrozen(PASSPORT.backup)).toBe(true);
  });

  it("refuse a retention that does not outlive a sync token, and out-of-range values", () => {
    const valid = { enabled: true, backup: { ...PASSPORT.backup } };
    expect(() => definePassport(valid)).not.toThrow();
    expect(() =>
      definePassport({
        ...valid,
        backup: { ...valid.backup, retentionMs: valid.backup.syncTokenTtlMs },
      }),
    ).toThrow(/retentionMs/);
    expect(() =>
      definePassport({ ...valid, backup: { ...valid.backup, maxDevices: 0 } }),
    ).toThrow();
    expect(() =>
      definePassport({ ...valid, backup: { ...valid.backup, extra: 1 } as never }),
    ).toThrow();
  });
});
