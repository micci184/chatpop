import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APP_ERROR_COPY,
  type AppErrorKind,
  type AppHttpErrorCode,
  ERROR_HOME_LABEL,
  ERROR_RETRY_COPY,
  errorKindFor,
  retryReadyAt,
} from "../../../src/client/features/errors/errorView";
import { ErrorPage } from "../../../src/client/pages/ErrorPage";
import { FATAL_ERROR_CLOSE_CODES, type FatalErrorCode } from "../../../src/shared/protocol";
import { HttpErrorCodeSchema, ProtocolErrorCodeSchema } from "../../../src/shared/schemas";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const KINDS = Object.keys(APP_ERROR_COPY) as AppErrorKind[];

function setup(kind: AppErrorKind, retryAvailable?: boolean) {
  const onRetry = vi.fn();
  const onHome = vi.fn();
  const view = render(
    <ErrorPage kind={kind} onRetry={onRetry} onHome={onHome} retryAvailable={retryAvailable} />,
  );
  const rerender = (next: boolean) =>
    view.rerender(
      <ErrorPage kind={kind} onRetry={onRetry} onHome={onHome} retryAvailable={next} />,
    );
  return { onRetry, onHome, rerender, user: userEvent.setup() };
}

describe("ErrorPage", () => {
  it.each(KINDS)("explains %s in plain words and focuses the heading", (kind) => {
    setup(kind);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe(APP_ERROR_COPY[kind].title);
    expect(screen.getByText(APP_ERROR_COPY[kind].body)).toBeTruthy();
    expect(document.activeElement).toBe(heading);
    expect(document.title).toBe(`${APP_ERROR_COPY[kind].title} | chatpop`);
  });

  it.each(KINDS)("%s: renders no codes, close codes, ids or exception text", (kind) => {
    setup(kind);
    const text = document.body.textContent ?? "";
    for (const code of [...ProtocolErrorCodeSchema.options, ...HttpErrorCodeSchema.options]) {
      expect(text).not.toContain(code);
    }
    expect(text).not.toMatch(/\b\d{3,4}\b|Error|undefined|null|[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it.each(KINDS.filter((kind) => APP_ERROR_COPY[kind].retry))(
    "%s: retry passes its intent and home goes home",
    async (kind) => {
      const { onRetry, onHome, user } = setup(kind);
      const retry = APP_ERROR_COPY[kind].retry;
      if (!retry) throw new Error("unreachable");
      await user.click(screen.getByRole("button", { name: retry.label }));
      expect(onRetry).toHaveBeenCalledExactlyOnceWith(retry.intent);
      const home = screen.queryByRole("button", { name: ERROR_HOME_LABEL });
      expect(Boolean(home)).toBe(APP_ERROR_COPY[kind].home);
      if (home) {
        await user.click(home);
        expect(onHome).toHaveBeenCalledOnce();
      }
    },
  );

  it("session errors ask to verify again; outdated asks to reload", () => {
    expect(APP_ERROR_COPY.session.retry?.intent).toBe("verify");
    expect(APP_ERROR_COPY.outdated.retry?.intent).toBe("reload");
    expect(APP_ERROR_COPY.connection.retry?.intent).toBe("search");
    expect(APP_ERROR_COPY.connection.home).toBe(true);
  });

  it("keeps retry disabled while the server asked to wait, then announces it", async () => {
    const { onRetry, rerender, user } = setup("busy", false);
    const retry = screen.getByRole("button", { name: APP_ERROR_COPY.busy.retry?.label ?? "" });
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    const hint = document.getElementById(retry.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(ERROR_RETRY_COPY.wait);
    expect(document.body.textContent).not.toMatch(/\d+\s*秒/);
    await user.click(retry);
    expect(onRetry).not.toHaveBeenCalled();

    rerender(true);
    expect(retry.getAttribute("aria-disabled")).toBeNull();
    expect(screen.queryByText(ERROR_RETRY_COPY.wait)).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(ERROR_RETRY_COPY.ready);
    await user.click(retry);
    expect(onRetry).toHaveBeenCalledExactlyOnceWith("search");
  });

  it("derives the retry time from retryAfterMs", () => {
    expect(retryReadyAt(1_000, 5_000)).toBe(6_000);
    expect(retryReadyAt(1_000, undefined)).toBe(1_000);
  });

  it("session copy does not assume the session expired", () => {
    expect(APP_ERROR_COPY.session.body).toContain("接続を確認できませんでした");
    expect(APP_ERROR_COPY.session.body).not.toContain("有効期限");
  });

  it("maintenance offers home only and never retries by itself", () => {
    vi.useFakeTimers();
    const { onRetry } = setup("unavailable");
    act(() => vi.advanceTimersByTime(10 * 60_000));
    expect(onRetry).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([ERROR_HOME_LABEL]);
  });
});

describe("errorKindFor", () => {
  it("maps every fatal protocol error", () => {
    const expected: Record<FatalErrorCode, AppErrorKind> = {
      session_invalid: "session",
      session_expired: "session",
      session_replaced: "replaced",
      unsupported_version: "outdated",
      service_unavailable: "unavailable",
      server_busy: "busy",
      policy_violation: "unknown",
    };
    for (const code of Object.keys(FATAL_ERROR_CLOSE_CODES) as FatalErrorCode[]) {
      expect(errorKindFor({ type: "protocol", code })).toBe(expected[code]);
    }
  });

  it("maps HTTP errors and a lost connection", () => {
    expect(errorKindFor({ type: "http", code: "session_invalid" })).toBe("session");
    expect(errorKindFor({ type: "http", code: "service_unavailable" })).toBe("unavailable");
    // Only POST /api/session returns 429: start over (verify) later.
    expect(errorKindFor({ type: "http", code: "rate_limited" })).toBe("too_many_starts");
    expect(APP_ERROR_COPY.too_many_starts.retry?.intent).toBe("verify");
    expect(errorKindFor({ type: "http", code: "internal_error" })).toBe("unknown");
    // Turnstile failures are retried in the landing page's human check, never on this screen.
    expect(KINDS).not.toContain("verification");
    // The Passport-only codes never reach this screen either (the Passport UI handles them).
    const notHere = [
      "turnstile_failed",
      "passport_signed_out",
      "recovery_failed",
      "capacity_reached",
    ];
    for (const code of HttpErrorCodeSchema.options) {
      if (notHere.includes(code)) continue;
      expect(KINDS).toContain(errorKindFor({ type: "http", code: code as AppHttpErrorCode }));
    }
    expect(errorKindFor({ type: "connection_lost" })).toBe("connection");
  });
});
