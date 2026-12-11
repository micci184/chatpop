import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APP_ERROR_COPY,
  type AppErrorKind,
  ERROR_HOME_LABEL,
  errorKindFor,
} from "../../../src/client/features/errors/errorView";
import { ErrorPage } from "../../../src/client/pages/ErrorPage";
import { FATAL_ERROR_CLOSE_CODES, type FatalErrorCode } from "../../../src/shared/protocol";
import { HttpErrorCodeSchema, ProtocolErrorCodeSchema } from "../../../src/shared/schemas";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const KINDS = Object.keys(APP_ERROR_COPY) as AppErrorKind[];

function setup(kind: AppErrorKind) {
  const onRetry = vi.fn();
  const onHome = vi.fn();
  render(<ErrorPage kind={kind} onRetry={onRetry} onHome={onHome} />);
  return { onRetry, onHome, user: userEvent.setup() };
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
    expect(errorKindFor({ type: "http", code: "rate_limited" })).toBe("busy");
    expect(errorKindFor({ type: "http", code: "turnstile_failed" })).toBe("verification");
    expect(errorKindFor({ type: "http", code: "internal_error" })).toBe("unknown");
    for (const code of HttpErrorCodeSchema.options) {
      expect(KINDS).toContain(errorKindFor({ type: "http", code }));
    }
    expect(errorKindFor({ type: "connection_lost" })).toBe("connection");
  });
});
