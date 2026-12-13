import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Opening hours on the client (HOURS-01). The repository's setting is "always open", so this file swaps
// in a daily window (21:00–23:00 in Japan) to exercise the closed and open states.
vi.mock("../../../src/config/opening-hours", async (original) => ({
  ...(await original<typeof import("../../../src/config/opening-hours")>()),
  OPENING_HOURS: { utcOffsetMinutes: 540, opens: "21:00", closes: "23:00" },
}));

import { HOURS_COPY_I18N } from "../../../src/client/features/hours/copy";
import {
  currentWindow,
  formatClock,
  remainingParts,
} from "../../../src/client/features/hours/format";
import { OpeningNotice } from "../../../src/client/features/hours/OpeningNotice";
import { useOpeningStatus } from "../../../src/client/features/hours/useOpeningStatus";
import { ERROR_COPY_I18N } from "../../../src/client/features/matching/copy";
import {
  initialMatchingState,
  matchingReducer,
} from "../../../src/client/features/matching/matchingState";
import { LOCALES } from "../../../src/client/i18n/locale";
import { LandingPage } from "../../../src/client/pages/LandingPage";
import { OPENING_HOURS } from "../../../src/config/opening-hours";
import { openingStatus } from "../../../src/shared/opening-hours";
import { PROTOCOL_VERSION as v } from "../../../src/shared/protocol";
import { ServerEventSchema } from "../../../src/shared/schemas";

const jst = (time: string, day = 14) => Date.parse(`2026-12-${day}T${time}:00+09:00`);
/** Clock times follow the machine's time zone, so expectations are formatted the same way. */
const clock = (time: string, day = 14) => formatClock(jst(time, day), "ja");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ online: 0, at: 0 }), { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("format", () => {
  it("rounds the remaining time up to whole minutes and never reports nothing", () => {
    expect(remainingParts(3 * 3_600_000 + 12 * 60_000)).toEqual({ hours: 3, minutes: 12 });
    expect(remainingParts(3 * 3_600_000 + 11 * 60_000 + 1)).toEqual({ hours: 3, minutes: 12 });
    expect(remainingParts(60 * 60_000)).toEqual({ hours: 1, minutes: 0 });
    expect(remainingParts(45 * 60_000)).toEqual({ hours: 0, minutes: 45 });
    expect(remainingParts(1)).toEqual({ hours: 0, minutes: 1 });
    expect(remainingParts(0)).toEqual({ hours: 0, minutes: 1 });
  });

  it("words the remaining time in every display language, without the parts that are 0", () => {
    expect(HOURS_COPY_I18N.ja.duration(3, 12)).toBe("3時間12分");
    expect(HOURS_COPY_I18N.ja.duration(1, 0)).toBe("1時間");
    expect(HOURS_COPY_I18N.ja.duration(0, 45)).toBe("45分");
    expect(HOURS_COPY_I18N.en.duration(3, 12)).toBe("3 h 12 min");
    expect(HOURS_COPY_I18N.ko.duration(3, 12)).toBe("3시간 12분");
    expect(HOURS_COPY_I18N["zh-Hans"].duration(3, 12)).toBe("3小时12分钟");
    for (const locale of LOCALES) {
      const copy = HOURS_COPY_I18N[locale];
      expect(copy.duration(0, 5)).not.toMatch(/^0|\s$/);
      expect(copy.opensAt("21:00")).toContain("21:00");
      expect(copy.daily("21:00", "23:00")).toMatch(/21:00.*23:00/);
      expect(copy.closedBody("21:00", "23:00")).toMatch(/21:00.*23:00/);
    }
  });

  it("gives the current window while open and the next one while closed", () => {
    expect(currentWindow(null, jst("12:00"))).toBeNull();
    expect(currentWindow(OPENING_HOURS, jst("22:10"))).toEqual({
      opensAt: jst("21:00"),
      closesAt: jst("23:00"),
    });
    expect(currentWindow(OPENING_HOURS, jst("23:10"))).toEqual({
      opensAt: jst("21:00", 15),
      closesAt: jst("23:00", 15),
    });
  });
});

describe("useOpeningStatus", () => {
  it("counts down by the minute and opens exactly at the opening time", () => {
    vi.setSystemTime(jst("20:58") + 20_000);
    const { result } = renderHook(() => useOpeningStatus());
    expect(result.current.status).toEqual({ open: false, opensAt: jst("21:00") });

    act(() => void vi.advanceTimersByTime(41_000));
    expect(result.current.now).toBeGreaterThanOrEqual(jst("20:59"));
    expect(result.current.status.open).toBe(false);

    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current.status).toEqual({ open: true, closesAt: jst("23:00") });
  });

  it("closes at the closing time", () => {
    vi.setSystemTime(jst("22:59") + 30_000);
    const { result } = renderHook(() => useOpeningStatus());
    expect(result.current.status.open).toBe(true);
    act(() => void vi.advanceTimersByTime(31_000));
    expect(result.current.status).toEqual({ open: false, opensAt: jst("21:00", 15) });
  });

  it("sets no timer when the service is always open", () => {
    vi.setSystemTime(jst("12:00"));
    const { result } = renderHook(() => useOpeningStatus(null));
    expect(result.current.status).toEqual({ open: true, closesAt: null });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("OpeningNotice", () => {
  it("shows the opening time, the remaining time and the daily window while closed", () => {
    const now = jst("17:48");
    render(<OpeningNotice status={openingStatus(OPENING_HOURS, now)} now={now} />);
    const text = document.querySelector("[data-opening=closed]")?.textContent ?? "";
    expect(text).toContain(`${clock("21:00")} にオープンします`);
    expect(text).toContain("あと3時間12分");
    expect(text).toContain(`毎日 ${clock("21:00")}〜${clock("23:00")} に開いています`);
    // Not announced on every minute.
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector("[aria-live]")).toBeNull();
  });

  it("shows one line with the closing time while open, and nothing when always open", () => {
    const now = jst("21:30");
    const { container, rerender } = render(
      <OpeningNotice status={openingStatus(OPENING_HOURS, now)} now={now} />,
    );
    expect(container.textContent).toBe(`${clock("23:00")} まで開いています`);
    rerender(<OpeningNotice status={{ open: true, closesAt: null }} now={now} hours={null} />);
    expect(container.textContent).toBe("");
  });
});

describe("LandingPage", () => {
  it("shows only the notice while closed", () => {
    vi.setSystemTime(jst("17:48"));
    render(<LandingPage onStart={() => {}} verification={{ siteKey: null }} />);
    expect(screen.queryByRole("button", { name: "はじめる" })).toBeNull();
    expect(document.body.textContent).not.toContain("同意したものとみなします");
    expect(document.querySelector("[data-opening=closed]")?.textContent).toContain("あと3時間12分");
    // No profile form without a way to start, and no online count while nobody can search.
    expect(screen.queryByRole("textbox", { name: "ニックネーム" })).toBeNull();
    expect(document.body.textContent).not.toContain("オンライン");
  });

  it("brings the start button back when the window opens, without a reload", () => {
    vi.setSystemTime(jst("20:59") + 30_000);
    render(<LandingPage onStart={() => {}} verification={{ siteKey: null }} />);
    expect(screen.queryByRole("button", { name: "はじめる" })).toBeNull();
    act(() => void vi.advanceTimersByTime(31_000));
    expect(screen.getByRole("button", { name: "はじめる" })).toBeTruthy();
    expect(document.body.textContent).toContain(`${clock("23:00")} まで開いています`);
    expect(screen.getByRole("textbox", { name: "ニックネーム" })).toBeTruthy();
  });
});

describe("waiting screen after a refused search", () => {
  const closed = ServerEventSchema.parse({
    v,
    type: "error",
    code: "closed",
    fatal: false,
    rejected: "queue.join",
    retryAfterMs: 7_200_000,
  });

  it("turns `closed` into its own kind, with the server's time until opening", () => {
    expect(matchingReducer(initialMatchingState, closed)).toEqual({
      status: "error",
      kind: "closed",
      retryAfterMs: 7_200_000,
    });
  });

  it("explains the daily window in every display language and offers no retry", () => {
    for (const locale of LOCALES) {
      const copy = ERROR_COPY_I18N[locale].closed;
      expect(copy.title).toBe(HOURS_COPY_I18N[locale].closedTitle);
      expect(copy.body).toContain(formatClock(jst("21:00"), locale));
      expect(copy.body).toContain(formatClock(jst("23:00"), locale));
      expect(copy.retry).toBeNull();
      expect(copy.home).toBe(true);
    }
  });
});
