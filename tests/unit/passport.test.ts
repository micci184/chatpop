import { afterEach, describe, expect, it, vi } from "vitest";
import {
  STAMP_SECRET_MIN_LENGTH,
  StampSecretError,
  signStamp,
  verifyStamp,
} from "../../src/server/passport/stamp";
import { isPassportRunning, resetPassportStopLogForTests } from "../../src/server/passport/switch";
import { STAMP_MAX_LENGTH, StampSchema, stampCountry } from "../../src/shared/passport";
import { decodeServerEvent, PROTOCOL_VERSION } from "../../src/shared/protocol";

// POP Passport stamps (PASS-02): the signed format, verification and the stop switch.

const KEY = "unit-test-passport-stamp-secret-0123456789";
const OTHER_KEY = "another-unit-test-stamp-secret-9876543210";
const NOW = 1_765_000_000_000;

afterEach(() => {
  vi.restoreAllMocks();
  resetPassportStopLogForTests();
});

describe("signStamp / verifyStamp", () => {
  it("signs a stamp holding only the format, the country and the issue time", async () => {
    const stamp = await signStamp(KEY, "JP", NOW);
    expect(stamp).toMatch(new RegExp(`^p1\\.JP\\.${NOW}\\.[A-Za-z0-9_-]{43}$`));
    expect(stamp.length).toBeLessThanOrEqual(STAMP_MAX_LENGTH);
    expect(StampSchema.safeParse(stamp).success).toBe(true);
    expect(stampCountry(stamp)).toBe("JP");
    expect(await verifyStamp([KEY], stamp)).toEqual({ country: "JP", issuedAt: NOW });
  });

  it("refuses tampered, foreign and malformed stamps", async () => {
    const stamp = await signStamp(KEY, "JP", NOW);
    const [, , issuedAt, tag] = stamp.split(".");
    const tampered = [
      `p1.US.${issuedAt}.${tag}`,
      `p1.JP.${Number(issuedAt) + 1}.${tag}`,
      `p2.JP.${issuedAt}.${tag}`,
      `p1.JP.${issuedAt}.${tag?.slice(0, -1)}${tag?.endsWith("A") ? "B" : "A"}`,
      `${stamp}x`,
      "",
      "p1.JP",
      `p1.XX.${issuedAt}.${tag}`,
      `p1.jp.${issuedAt}.${tag}`,
    ];
    for (const value of tampered) expect(await verifyStamp([KEY], value)).toBeNull();
    // Another key's stamp, e.g. a stamp from someone else's deployment.
    expect(await verifyStamp([OTHER_KEY], stamp)).toBeNull();
  });

  it("refuses a non-canonical tag spelling of the same bytes", async () => {
    const stamp = await signStamp(KEY, "FR", NOW);
    const tag = stamp.split(".")[3] ?? "";
    // The last base64url character carries 2 unused bits: flipping one changes the text, not the bytes.
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const last = alphabet.indexOf(tag.at(-1) ?? "A");
    const twin = `${tag.slice(0, -1)}${alphabet[last ^ 1]}`;
    expect(await verifyStamp([KEY], stamp.replace(tag, twin))).toBeNull();
  });

  it("accepts the previous key during a rotation, and skips an unusable previous key", async () => {
    const old = await signStamp(OTHER_KEY, "KR", NOW);
    expect(await verifyStamp([KEY, OTHER_KEY], old)).toEqual({ country: "KR", issuedAt: NOW });
    expect(await verifyStamp([KEY], old)).toBeNull();
    const fresh = await signStamp(KEY, "KR", NOW);
    expect(await verifyStamp([KEY, undefined], fresh)).not.toBeNull();
    expect(await verifyStamp([KEY, "short"], fresh)).not.toBeNull();
  });

  it("fails closed without a usable key", async () => {
    for (const secret of [undefined, "", "x".repeat(STAMP_SECRET_MIN_LENGTH - 1)]) {
      await expect(signStamp(secret, "JP", NOW)).rejects.toBeInstanceOf(StampSecretError);
      await expect(verifyStamp([secret], "p1.JP.1.x")).rejects.toBeInstanceOf(StampSecretError);
    }
  });

  it("never signs a country outside the dataset", async () => {
    await expect(signStamp(KEY, "XX" as "JP", NOW)).rejects.toThrow();
    await expect(signStamp(KEY, "JP", 0)).rejects.toThrow();
  });
});

describe("stamp format (shared with the SPA)", () => {
  it.each([
    "",
    "p1.JP.0.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "p1.T1.1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "p1.JP.1.AAAA",
    `p1.JP.1.${"A".repeat(43)}.extra`,
    "x".repeat(200),
  ])("reads no country from %j", (value) => {
    expect(stampCountry(value)).toBeNull();
    expect(StampSchema.safeParse(value).success).toBe(false);
  });

  it("is refused in passport.stamp when malformed", () => {
    const frame = (stamp: string) =>
      JSON.stringify({
        v: PROTOCOL_VERSION,
        type: "passport.stamp",
        matchId: "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
        stamp,
      });
    expect(decodeServerEvent(frame(`p1.JP.1.${"A".repeat(43)}`)).ok).toBe(true);
    expect(decodeServerEvent(frame("p1.XX.1.AAAA")).ok).toBe(false);
  });
});

describe("isPassportRunning", () => {
  it("runs when the build enables it and PASSPORT_STOP is off or unset", () => {
    expect(isPassportRunning({ PASSPORT_STOP: "off" }, true)).toBe(true);
    expect(isPassportRunning({}, true)).toBe(true);
  });

  it("stops with PASSPORT_STOP on, or when the build disables it", () => {
    expect(isPassportRunning({ PASSPORT_STOP: "on" }, true)).toBe(false);
    expect(isPassportRunning({ PASSPORT_STOP: "off" }, false)).toBe(false);
  });

  it("fails closed on an unknown value and logs the category once", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(isPassportRunning({ PASSPORT_STOP: "yes" }, true)).toBe(false);
    expect(isPassportRunning({ PASSPORT_STOP: "yes" }, true)).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({ event: "passport_stop_misconfigured", category: "unknown_value" }),
    );
  });
});
