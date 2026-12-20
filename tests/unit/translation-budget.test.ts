import { afterEach, describe, expect, it, vi } from "vitest";
import { defineTranslation, TRANSLATION } from "../../src/config/translation";
import { decide, expiredWindows, utcDay } from "../../src/server/translation/budget";
import {
  isTranslationRunning,
  resetTranslationStopLogForTests,
} from "../../src/server/translation/switch";

// TRANS-02: the counting rules of the server translation path and its kill switch.

const LIMITS = { dailyCap: 3, perSessionPerMinute: 2 };
const NOON = Date.UTC(2026, 11, 21, 12, 0, 0);

afterEach(() => {
  vi.restoreAllMocks();
  resetTranslationStopLogForTests();
});

describe("translation budget", () => {
  it("counts per UTC day, which resets at midnight UTC like the Workers AI allocation", () => {
    expect(utcDay(NOON)).toBe("2026-12-21");
    expect(utcDay(Date.UTC(2026, 11, 21, 23, 59, 59))).toBe("2026-12-21");
    expect(utcDay(Date.UTC(2026, 11, 22, 0, 0, 0))).toBe("2026-12-22");
  });

  it("allows up to the session's per-minute limit, then refuses until the minute is over", () => {
    let day = { day: utcDay(NOON), used: 0 };
    let window: { start: number; count: number } | undefined;
    const take = (now: number) => {
      const result = decide({ ...LIMITS, dailyCap: 100 }, day, window, now);
      day = result.day;
      window = result.window;
      return result.decision;
    };
    expect(take(NOON)).toBe("ok");
    expect(take(NOON + 1_000)).toBe("ok");
    expect(take(NOON + 2_000)).toBe("rate_limited");
    expect(day.used).toBe(2);
    expect(take(NOON + 60_000)).toBe("ok");
  });

  it("refuses everyone once the day's cap is reached, and starts again the next day", () => {
    const full = { day: utcDay(NOON), used: LIMITS.dailyCap };
    expect(decide(LIMITS, full, undefined, NOON).decision).toBe("capacity_reached");
    const tomorrow = decide(LIMITS, full, undefined, NOON + 24 * 60 * 60_000);
    expect(tomorrow.decision).toBe("ok");
    expect(tomorrow.day).toEqual({ day: "2026-12-22", used: 1 });
  });

  it("checks the session before the day, so a refused session uses none of the day's budget", () => {
    const window = { start: NOON, count: LIMITS.perSessionPerMinute };
    const result = decide(LIMITS, { day: utcDay(NOON), used: 0 }, window, NOON + 1);
    expect(result.decision).toBe("rate_limited");
    expect(result.day.used).toBe(0);
  });

  it("keeps the current window when the clock goes backwards (fail closed)", () => {
    const window = { start: NOON, count: LIMITS.perSessionPerMinute };
    expect(decide(LIMITS, { day: utcDay(NOON), used: 0 }, window, NOON - 5_000).decision).toBe(
      "rate_limited",
    );
  });

  it("drops finished windows", () => {
    const windows = new Map([
      ["old", { start: NOON - 60_000, count: 1 }],
      ["new", { start: NOON - 1_000, count: 1 }],
    ]);
    expect(expiredWindows(windows, NOON)).toEqual(["old"]);
  });

  it("ships the operator's decision: 3,000 a day, within the free allocation", () => {
    expect(TRANSLATION.dailyCap).toBe(3_000);
    expect(TRANSLATION.model).toBe("@cf/meta/m2m100-1.2b");
    expect(() => defineTranslation({ ...TRANSLATION, dailyCap: 0 })).toThrow(/dailyCap/);
  });
});

describe("TRANSLATION_STOP", () => {
  it("runs when off or unset, stops when on", () => {
    expect(isTranslationRunning({})).toBe(true);
    expect(isTranslationRunning({ TRANSLATION_STOP: "off" })).toBe(true);
    expect(isTranslationRunning({ TRANSLATION_STOP: "on" })).toBe(false);
  });

  it("fails closed on any other value, logging only a category once", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(isTranslationRunning({ TRANSLATION_STOP: "true" })).toBe(false);
    expect(isTranslationRunning({ TRANSLATION_STOP: "yes" })).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toEqual({
      event: "translation_stop_misconfigured",
      category: "unknown_value",
    });
  });
});
