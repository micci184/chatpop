import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANDING_COPY } from "../../../src/client/features/landing/copy";
import { ONLINE_COPY_I18N } from "../../../src/client/features/presence/copy";
import { fetchOnline, ONLINE_MAX_AGE_MS } from "../../../src/client/features/presence/fetchOnline";
import { OnlineCount } from "../../../src/client/features/presence/OnlineCount";
import {
  ONLINE_REFRESH_MS,
  useOnlineCount,
} from "../../../src/client/features/presence/useOnlineCount";
import { LOCALES, LocaleProvider } from "../../../src/client/i18n/locale";
import { LandingPage } from "../../../src/client/pages/LandingPage";

// Online count on the landing page (PRESENCE-02, docs/feature-expansion-plan.md §6).

const NOW = 1_800_000_000_000;

function respond(body: unknown, status = 200) {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
}

describe("fetchOnline", () => {
  it("GETs /api/online without credentials and returns the validated count", async () => {
    const fetchFn = respond({ online: 128, at: NOW - 1_000 });
    await expect(fetchOnline(fetchFn as unknown as typeof fetch, () => NOW)).resolves.toBe(128);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("/api/online");
    expect(init).toMatchObject({ method: "GET", credentials: "omit" });
  });

  it("returns a real 0", async () => {
    const fetchFn = respond({ online: 0, at: NOW });
    await expect(fetchOnline(fetchFn as unknown as typeof fetch, () => NOW)).resolves.toBe(0);
  });

  it("returns null for a count older than two minutes, and accepts one just inside", async () => {
    expect(ONLINE_MAX_AGE_MS).toBe(120_000);
    const stale = respond({ online: 5, at: NOW - ONLINE_MAX_AGE_MS - 1 });
    await expect(fetchOnline(stale as unknown as typeof fetch, () => NOW)).resolves.toBeNull();
    const fresh = respond({ online: 5, at: NOW - ONLINE_MAX_AGE_MS });
    await expect(fetchOnline(fresh as unknown as typeof fetch, () => NOW)).resolves.toBe(5);
  });

  it.each([
    ["a 503", respond({ error: "service_unavailable" }, 503)],
    ["a 500", respond({ error: "internal_error" }, 500)],
    ["a negative count", respond({ online: -1, at: NOW })],
    ["a fractional count", respond({ online: 1.5, at: NOW })],
    ["a string count", respond({ online: "128", at: NOW })],
    ["extra fields", respond({ online: 1, at: NOW, sessions: ["x"] })],
    ["a non-JSON body", vi.fn(async () => new Response("<html>", { status: 200 }))],
    [
      "a network error",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    ],
  ])("returns null for %s", async (_name, fetchFn) => {
    await expect(fetchOnline(fetchFn as unknown as typeof fetch, () => NOW)).resolves.toBeNull();
  });

  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted")));
          }),
      );
      const result = fetchOnline(fetchFn as unknown as typeof fetch, () => NOW);
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("OnlineCount", () => {
  afterEach(cleanup);

  it("shows the dot and the formatted number; the dot is hidden from assistive tech", () => {
    const { container } = render(
      <LocaleProvider initial="ja">
        <OnlineCount count={1234} />
      </LocaleProvider>,
    );
    expect(container.textContent).toBe("1,234人がオンライン");
    expect(container.querySelector("strong")?.textContent).toBe("1,234");
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    // Not announced on refresh.
    expect(container.querySelector("[aria-live]")).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it("shows a real 0", () => {
    const { container } = render(
      <LocaleProvider initial="en">
        <OnlineCount count={0} />
      </LocaleProvider>,
    );
    expect(container.textContent).toBe("0 online");
  });

  it("keeps the line (and its height) but shows nothing without a count", () => {
    const { container } = render(
      <LocaleProvider initial="en">
        <OnlineCount count={null} />
      </LocaleProvider>,
    );
    const line = container.firstElementChild as HTMLElement;
    expect(line.textContent).toBe("");
    expect(line.className).toContain("min-h-8");
  });

  it.each(LOCALES)("has copy for %s", (locale) => {
    const { suffix } = ONLINE_COPY_I18N[locale];
    expect(suffix.trim().length).toBeGreaterThan(0);
    if (locale !== "ja") expect(suffix).not.toMatch(/[\u3040-\u30ff]/u);
    // Latin-script languages write it in Latin letters; the others must not fall back to English.
    if (!["en", "es", "fr"].includes(locale)) expect(suffix).not.toMatch(/[A-Za-z]/u);
  });

  it("formats numbers for the locale", () => {
    const { container } = render(
      <LocaleProvider initial="en">
        <OnlineCount count={12345} />
      </LocaleProvider>,
    );
    expect(container.textContent).toBe("12,345 online");
  });
});

function Probe({ load }: { load: () => Promise<number | null> }) {
  const count = useOnlineCount(load);
  return <output>{count === null ? "none" : String(count)}</output>;
}

let visibility: DocumentVisibilityState = "visible";

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useOnlineCount", () => {
  beforeEach(() => {
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    // Restore the prototype getter.
    delete (document as unknown as { visibilityState?: unknown }).visibilityState;
  });

  it("fetches on mount and every 60 s while visible", async () => {
    expect(ONLINE_REFRESH_MS).toBe(60_000);
    let value = 3;
    const load = vi.fn(async () => value);
    render(<Probe load={load} />);
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("3");

    value = 4;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONLINE_REFRESH_MS);
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toBe("4");
  });

  it("hides the count when a refresh fails instead of keeping an old number", async () => {
    const load = vi
      .fn<() => Promise<number | null>>()
      .mockResolvedValueOnce(9)
      .mockResolvedValue(null);
    render(<Probe load={load} />);
    await act(async () => {});
    expect(screen.getByRole("status").textContent).toBe("9");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONLINE_REFRESH_MS);
    });
    expect(screen.getByRole("status").textContent).toBe("none");
  });

  it("treats a rejected load as no count", async () => {
    const load = vi.fn(async (): Promise<number | null> => {
      throw new Error("boom");
    });
    render(<Probe load={load} />);
    await act(async () => {});
    expect(screen.getByRole("status").textContent).toBe("none");
  });

  it("pauses while the page is hidden and refreshes at once when it is shown again", async () => {
    const load = vi.fn(async () => 1);
    render(<Probe load={load} />);
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);

    act(() => setVisibility("hidden"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONLINE_REFRESH_MS * 5);
    });
    expect(load).toHaveBeenCalledTimes(1);

    await act(async () => {
      setVisibility("visible");
    });
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONLINE_REFRESH_MS);
    });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("does not fetch when mounted in a hidden tab, and stops after unmount", async () => {
    visibility = "hidden";
    const load = vi.fn(async () => 1);
    const { unmount } = render(<Probe load={load} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONLINE_REFRESH_MS * 2);
    });
    expect(load).not.toHaveBeenCalled();
    await act(async () => {
      setVisibility("visible");
    });
    expect(load).toHaveBeenCalledTimes(1);
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONLINE_REFRESH_MS * 2);
    });
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("landing page", () => {
  afterEach(cleanup);

  it("shows the count under the tagline", async () => {
    const load = async () => 42;
    render(
      <LocaleProvider initial="ja">
        <LandingPage onStart={() => {}} loadOnline={load} />
      </LocaleProvider>,
    );
    expect((await screen.findByText("42")).tagName).toBe("STRONG");
    expect(screen.getByText("42").parentElement?.textContent).toBe("42人がオンライン");
  });

  it("shows no count and keeps the start button usable when the count fails", async () => {
    const load = async () => null;
    render(
      <LocaleProvider initial="ja">
        <LandingPage onStart={() => {}} loadOnline={load} />
      </LocaleProvider>,
    );
    await act(async () => {});
    expect(screen.queryByText(/オンライン/u)).toBeNull();
    const cta = screen.getByRole("button", { name: new RegExp(LANDING_COPY.cta, "u") });
    expect((cta as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(cta);
  });
});
