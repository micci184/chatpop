import { describe, expect, it } from "vitest";
import { reportRetryAfterMs } from "../../src/server/security/report-limit";

const T0 = 1_800_000_000_000;
const RATE = { count: 3, windowMs: 60_000 };

describe("reportRetryAfterMs", () => {
  it("allows reports while fewer than `count` fall in the window", () => {
    expect(reportRetryAfterMs([], T0, RATE)).toBe(0);
    expect(reportRetryAfterMs([T0 - 2, T0 - 1], T0, RATE)).toBe(0);
  });

  it("ignores reports that already left the window", () => {
    expect(reportRetryAfterMs([T0 - 60_000, T0 - 70_000, T0 - 1, T0], T0, RATE)).toBe(0);
  });

  it("at the limit, waits until enough reports leave the window (input order does not matter)", () => {
    expect(reportRetryAfterMs([T0, T0 - 10_000, T0 - 50_000], T0, RATE)).toBe(10_000);
    // Four in the window: the second oldest must leave too.
    expect(reportRetryAfterMs([T0 - 50_000, T0 - 40_000, T0 - 1, T0], T0, RATE)).toBe(20_000);
  });

  it("never answers 0 while refusing", () => {
    expect(reportRetryAfterMs([T0 - 59_999, T0, T0], T0 + 0.5, RATE)).toBeGreaterThanOrEqual(1);
  });
});
