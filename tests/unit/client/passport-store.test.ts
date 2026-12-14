import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addStamp,
  EMPTY_PASSPORT,
  markStampsSeen,
  PASSPORT_STORAGE_KEY,
  parsePassport,
  passportJoinFlags,
  readPassport,
  resetPassportForTests,
  setPassportSettings,
  subscribePassport,
} from "../../../src/client/features/passport/store";

// The POP Passport collection on the device (PASS-02): settings and stamps in localStorage.

const stamp = (country: string, at = 1_765_000_000_000) => `p1.${country}.${at}.${"A".repeat(43)}`;

beforeEach(() => {
  localStorage.clear();
  resetPassportForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Passport store", () => {
  it("starts empty with both settings off", () => {
    expect(readPassport()).toEqual(EMPTY_PASSPORT);
    expect(passportJoinFlags(readPassport(), true)).toBeUndefined();
  });

  it("keeps the settings independent and sends only those that are on", () => {
    setPassportSettings({ shareCountry: true });
    expect(passportJoinFlags(readPassport(), true)).toEqual({ shareCountry: true });
    setPassportSettings({ collect: true });
    expect(passportJoinFlags(readPassport(), true)).toEqual({ collect: true, shareCountry: true });
    setPassportSettings({ shareCountry: false });
    expect(passportJoinFlags(readPassport(), true)).toEqual({ collect: true });
    // A build without Passport sends nothing, whatever is stored.
    expect(passportJoinFlags(readPassport(), false)).toBeUndefined();
  });

  it("stores a new stamp once, marks it unseen, and ignores duplicates and malformed stamps", () => {
    const listener = vi.fn();
    subscribePassport(listener);
    expect(addStamp(stamp("JP"))).toBe("JP");
    expect(addStamp(stamp("JP", 1_765_000_000_001))).toBeNull();
    expect(addStamp("p1.XX.1.short")).toBeNull();
    expect(addStamp(stamp("FR"))).toBe("FR");
    expect(listener).toHaveBeenCalledTimes(2);
    const state = readPassport();
    expect(state.stamps).toEqual({ JP: stamp("JP"), FR: stamp("FR") });
    expect(state.unseen).toEqual(["JP", "FR"]);

    markStampsSeen(["JP"]);
    expect(readPassport().unseen).toEqual(["FR"]);
    markStampsSeen();
    expect(readPassport().unseen).toEqual([]);
  });

  it("persists across pages under one key: settings, stamps, nickname and backup status only", () => {
    setPassportSettings({ collect: true });
    addStamp(stamp("KR"));
    const raw = localStorage.getItem(PASSPORT_STORAGE_KEY);
    expect(JSON.parse(raw ?? "null")).toEqual({
      v: 2,
      collect: true,
      shareCountry: false,
      stamps: { KR: stamp("KR") },
      unseen: ["KR"],
      nickname: null,
      backup: { on: false, stampsPending: false, nicknamePending: false, lost: false },
    });
    resetPassportForTests();
    expect(readPassport().stamps).toEqual({ KR: stamp("KR") });
  });

  it.each([
    ["not JSON", "{"],
    [
      "another version",
      JSON.stringify({ v: 3, collect: true, shareCountry: false, stamps: {}, unseen: [] }),
    ],
    ["a version without its fields", JSON.stringify({ v: 2, collect: true })],
    [
      "extra fields",
      JSON.stringify({ v: 1, collect: true, shareCountry: false, stamps: {}, unseen: [], id: "x" }),
    ],
    [
      "wrong types",
      JSON.stringify({ v: 1, collect: "yes", shareCountry: false, stamps: {}, unseen: [] }),
    ],
  ])("drops corrupt data (%s)", (_, raw) => {
    expect(parsePassport(raw)).toEqual(EMPTY_PASSPORT);
  });

  it("drops stamps under the wrong country, malformed stamps and unseen countries without a stamp", () => {
    const raw = JSON.stringify({
      v: 1,
      collect: true,
      shareCountry: true,
      stamps: { JP: stamp("JP"), US: stamp("FR"), XX: stamp("XX"), KR: "edited" },
      unseen: ["JP", "JP", "US", "ZZ", 3],
    });
    expect(parsePassport(raw)).toEqual({
      collect: true,
      shareCountry: true,
      stamps: { JP: stamp("JP") },
      unseen: ["JP"],
      nickname: null,
      backup: EMPTY_PASSPORT.backup,
    });
  });

  it("keeps working in memory when storage refuses writes", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    setPassportSettings({ collect: true });
    expect(addStamp(stamp("TH"))).toBe("TH");
    expect(readPassport().stamps).toEqual({ TH: stamp("TH") });
  });
});
