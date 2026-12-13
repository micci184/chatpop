import { describe, expect, it } from "vitest";
import {
  defineOpeningHours,
  OPENING_HOURS,
  type OpeningHours,
  OpeningHoursSchema,
} from "../../src/config/opening-hours";
import { openingStatus, windowLengthMs } from "../../src/shared/opening-hours";

// Opening hours (HOURS-01): the setting's validation and the open / closed arithmetic.

const JST: NonNullable<OpeningHours> = { utcOffsetMinutes: 540, opens: "21:00", closes: "23:00" };
/** A moment on 2026-12-14 (and following days) given as Japan time. */
const jst = (time: string, day = 14) => Date.parse(`2026-12-${day}T${time}:00+09:00`);

describe("OPENING_HOURS setting", () => {
  it("is always open in this repository", () => {
    expect(OPENING_HOURS).toBeNull();
    expect(openingStatus(OPENING_HOURS, Date.now())).toEqual({ open: true, closesAt: null });
  });

  it("accepts a daily window and freezes it", () => {
    const hours = defineOpeningHours({ ...JST });
    expect(hours).toEqual(JST);
    expect(Object.isFrozen(hours)).toBe(true);
  });

  it.each([
    ["a time that is not HH:MM", { ...JST, opens: "9:00" }],
    ["an hour past 23", { ...JST, closes: "24:00" }],
    ["a minute past 59", { ...JST, closes: "22:60" }],
    ["equal times", { ...JST, closes: "21:00" }],
    ["a fractional offset", { ...JST, utcOffsetMinutes: 540.5 }],
    ["an offset beyond +14:00", { ...JST, utcOffsetMinutes: 841 }],
    ["an offset beyond -12:00", { ...JST, utcOffsetMinutes: -721 }],
    ["an unknown field", { ...JST, weekdays: [1] }],
    ["a missing field", { utcOffsetMinutes: 540, opens: "21:00" }],
  ])("rejects %s", (_name, value) => {
    expect(OpeningHoursSchema.safeParse(value).success).toBe(false);
    expect(() => defineOpeningHours(value as OpeningHours)).toThrow(/Invalid OPENING_HOURS/);
  });
});

describe("openingStatus", () => {
  it("is closed before the window and names today's opening", () => {
    expect(openingStatus(JST, jst("17:48"))).toEqual({ open: false, opensAt: jst("21:00") });
    expect(openingStatus(JST, jst("20:59"))).toEqual({ open: false, opensAt: jst("21:00") });
  });

  it("is open from the opening minute until the closing minute", () => {
    expect(openingStatus(JST, jst("21:00"))).toEqual({ open: true, closesAt: jst("23:00") });
    expect(openingStatus(JST, jst("22:59"))).toEqual({ open: true, closesAt: jst("23:00") });
    expect(openingStatus(JST, jst("23:00") - 1)).toEqual({ open: true, closesAt: jst("23:00") });
  });

  it("is closed from the closing minute and names tomorrow's opening", () => {
    expect(openingStatus(JST, jst("23:00"))).toEqual({ open: false, opensAt: jst("21:00", 15) });
    expect(openingStatus(JST, jst("00:30", 15))).toEqual({
      open: false,
      opensAt: jst("21:00", 15),
    });
  });

  it("uses the configured clock, not UTC", () => {
    // 21:30 in Japan is 12:30 UTC: open there, although 12:30 is far from 21:00 on the UTC clock.
    expect(openingStatus(JST, Date.parse("2026-12-14T12:30:00Z")).open).toBe(true);
    expect(
      openingStatus({ ...JST, utcOffsetMinutes: 0 }, Date.parse("2026-12-14T12:30:00Z")),
    ).toEqual({
      open: false,
      opensAt: Date.parse("2026-12-14T21:00:00Z"),
    });
    // A negative offset: 21:30 in New York (UTC-5) is 02:30 UTC the next day.
    expect(
      openingStatus({ ...JST, utcOffsetMinutes: -300 }, Date.parse("2026-12-15T02:30:00Z")),
    ).toEqual({ open: true, closesAt: Date.parse("2026-12-15T04:00:00Z") });
  });

  it("handles a window that runs past midnight", () => {
    const late: NonNullable<OpeningHours> = {
      utcOffsetMinutes: 540,
      opens: "22:00",
      closes: "02:00",
    };
    expect(windowLengthMs(late)).toBe(4 * 60 * 60_000);
    expect(openingStatus(late, jst("23:30"))).toEqual({ open: true, closesAt: jst("02:00", 15) });
    expect(openingStatus(late, jst("01:59", 15))).toEqual({
      open: true,
      closesAt: jst("02:00", 15),
    });
    expect(openingStatus(late, jst("02:00", 15))).toEqual({
      open: false,
      opensAt: jst("22:00", 15),
    });
    expect(openingStatus(late, jst("12:00"))).toEqual({ open: false, opensAt: jst("22:00") });
  });

  it("always answers with a moment in the future", () => {
    for (let minute = 0; minute < 48 * 60; minute += 7) {
      const now = jst("00:00") + minute * 60_000;
      const status = openingStatus(JST, now);
      const next = status.open ? status.closesAt : status.opensAt;
      expect(next).toBeGreaterThan(now);
      expect((next as number) - now).toBeLessThanOrEqual(22 * 60 * 60_000);
    }
  });
});
