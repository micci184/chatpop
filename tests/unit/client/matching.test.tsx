import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  initialMatchingState,
  type MatchingAction,
  type MatchingViewState,
  matchingReducer,
} from "../../../src/client/features/matching/matchingState";
import {
  MATCH_TRANSITION_FALLBACK_MS,
  matchTransitionMs,
  WaitingPage,
} from "../../../src/client/pages/WaitingPage";
import { PROTOCOL_VERSION as v } from "../../../src/shared/protocol";
import { ServerEventSchema } from "../../../src/shared/schemas";
import type { ServerEvent } from "../../../src/shared/types";

const MATCH_ID = "3f2b8c1e-5d4a-4f6b-9c7d-1a2b3c4d5e6f";

/** Mock server events, validated against the shared protocol schema like real frames. */
const ev = (event: ServerEvent): ServerEvent => ServerEventSchema.parse(event);
const waitingEvent = ev({ v, type: "queue.waiting", expiresAt: 1_800_000_000_000 });
const cancelledEvent = ev({ v, type: "queue.left", reason: "cancelled" });
const expiredEvent = ev({ v, type: "queue.left", reason: "expired" });
const matchEvent = ev({
  v,
  type: "match.found",
  matchId: MATCH_ID,
  partner: {},
  endsAt: 300_000,
  serverNow: 0,
});
const queueFull = ev({
  v,
  type: "error",
  code: "queue_full",
  fatal: false,
  rejected: "queue.join",
  retryAfterMs: 5000,
});
const rateLimited = ev({
  v,
  type: "error",
  code: "rate_limited",
  fatal: false,
  rejected: "queue.join",
  retryAfterMs: 3000,
});
const stopped = ev({ v, type: "error", code: "service_unavailable", fatal: true });

function reduce(...actions: MatchingAction[]): MatchingViewState {
  return actions.reduce(matchingReducer, initialMatchingState);
}

describe("matchingReducer", () => {
  it("starts waiting and records the server's expiry without leaving WAITING", () => {
    expect(reduce()).toEqual({ status: "waiting", cancelling: false });
    expect(reduce(waitingEvent)).toEqual({
      status: "waiting",
      cancelling: false,
      expiresAt: 1_800_000_000_000,
    });
  });

  it("waits for queue.left after a cancel request", () => {
    expect(reduce(waitingEvent, { type: "local.cancel" })).toMatchObject({ cancelling: true });
    expect(reduce(waitingEvent, { type: "local.cancel" }, cancelledEvent)).toEqual({
      status: "cancelled",
    });
  });

  it("maps queue.left{expired} and match.found", () => {
    expect(reduce(waitingEvent, expiredEvent)).toEqual({ status: "expired" });
    expect(reduce(waitingEvent, matchEvent)).toEqual({
      status: "matched",
      matchId: MATCH_ID,
      cancelRequested: false,
    });
  });

  const rejectedCancel = ev({
    v,
    type: "error",
    code: "invalid_state",
    fatal: false,
    rejected: "queue.cancel",
  });

  it("marks a match that crossed the user's cancel, so the chat owner can decide to leave", () => {
    const state = reduce(waitingEvent, { type: "local.cancel" }, matchEvent, rejectedCancel);
    expect(state).toEqual({ status: "matched", matchId: MATCH_ID, cancelRequested: true });
  });

  it("clears a pending cancel when the server rejects it, so the button cannot stay stuck", () => {
    const state = reduce(waitingEvent, { type: "local.cancel" }, rejectedCancel);
    expect(state).toMatchObject({ status: "waiting", cancelling: false });
    expect(matchingReducer(state, matchEvent)).toMatchObject({ cancelRequested: false });
  });

  it("turns rejected joins, fatal errors and connection loss into error kinds", () => {
    expect(reduce(queueFull)).toEqual({ status: "error", kind: "busy", retryAfterMs: 5000 });
    expect(reduce(rateLimited)).toEqual({
      status: "error",
      kind: "rate_limited",
      retryAfterMs: 3000,
    });
    expect(reduce(waitingEvent, stopped)).toMatchObject({ status: "error", kind: "unavailable" });
    expect(
      reduce(waitingEvent, ev({ v, type: "error", code: "session_expired", fatal: true })),
    ).toMatchObject({ kind: "session" });
    expect(
      reduce(waitingEvent, ev({ v, type: "error", code: "session_replaced", fatal: true })),
    ).toMatchObject({ kind: "replaced" });
    expect(
      reduce(waitingEvent, ev({ v, type: "error", code: "unsupported_version", fatal: true })),
    ).toMatchObject({ kind: "outdated" });
    expect(
      reduce(waitingEvent, ev({ v, type: "error", code: "policy_violation", fatal: true })),
    ).toMatchObject({ kind: "failed" });
    expect(reduce(waitingEvent, { type: "connection.lost" })).toEqual({
      status: "error",
      kind: "connection",
    });
  });

  it("turns any other rejection of queue.join into an error; only a duplicate join is ignored", () => {
    for (const code of ["invalid_event", "unknown_event", "internal_error"] as const) {
      const rejected = ev({ v, type: "error", code, fatal: false, rejected: "queue.join" });
      expect(reduce(rejected)).toEqual({ status: "error", kind: "failed" });
    }
    const duplicate = ev({
      v,
      type: "error",
      code: "invalid_state",
      fatal: false,
      rejected: "queue.join",
    });
    expect(reduce(waitingEvent, duplicate)).toEqual(reduce(waitingEvent));
  });

  it("leaves end states on a fatal error or connection loss (the socket is gone)", () => {
    expect(reduce(cancelledEvent, stopped)).toMatchObject({ status: "error", kind: "unavailable" });
    expect(
      reduce(cancelledEvent, ev({ v, type: "error", code: "session_replaced", fatal: true })),
    ).toMatchObject({ status: "error", kind: "replaced" });
    expect(reduce(expiredEvent, { type: "connection.lost" })).toEqual({
      status: "error",
      kind: "connection",
    });
    expect(reduce(queueFull, stopped)).toMatchObject({ status: "error", kind: "unavailable" });
  });

  it("ignores non-fatal errors that did not reject queue.join", () => {
    const stale = ev({ v, type: "error", code: "invalid_event", fatal: false });
    expect(reduce(waitingEvent, stale)).toEqual(reduce(waitingEvent));
  });

  it("keeps end states until the user searches again, and never leaves matched", () => {
    const cancelled = reduce(cancelledEvent);
    expect(matchingReducer(cancelled, matchEvent)).toBe(cancelled);
    expect(matchingReducer(cancelled, queueFull)).toBe(cancelled);
    expect(matchingReducer(cancelled, { type: "local.join" })).toEqual(initialMatchingState);
    const matched = reduce(matchEvent);
    expect(matchingReducer(matched, { type: "local.join" })).toBe(matched);
    expect(matchingReducer(matched, { type: "connection.lost" })).toBe(matched);
    expect(matchingReducer(matched, stopped)).toBe(matched);
  });
});

// --- Screen tests ----------------------------------------------------------------------------

let reducedMotion = false;
beforeEach(() => {
  reducedMotion = false;
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") && reducedMotion,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

let dispatch: (action: MatchingAction) => void = () => {};
const handlers = {
  onCancel: vi.fn(),
  onRetry: vi.fn(),
  onHome: vi.fn(),
  onMatchTransitionEnd: vi.fn(),
};

/** Drives the page the way I-18 will: server events → reducer → view state. */
function Harness() {
  const [state, send] = useReducer(matchingReducer, initialMatchingState);
  dispatch = send;
  return (
    <WaitingPage
      state={state}
      onCancel={() => {
        handlers.onCancel();
        send({ type: "local.cancel" });
      }}
      onRetry={(intent) => {
        handlers.onRetry(intent);
        send({ type: "local.join" });
      }}
      onHome={handlers.onHome}
      onMatchTransitionEnd={handlers.onMatchTransitionEnd}
    />
  );
}

function renderPage() {
  for (const fn of Object.values(handlers)) fn.mockClear();
  render(<Harness />);
  act(() => dispatch(waitingEvent));
}

const heading = () => screen.getByRole("heading", { level: 1 });
const status = () => screen.getByRole("status");
const visual = () => document.querySelector("[data-animation]");

describe("WaitingPage", () => {
  it("shows the searching state with a cancel action and no counts or estimates", () => {
    renderPage();
    expect(heading().textContent).toBe("誰かをさがしてるよ");
    // Nothing is announced on arrival: the shell focuses the heading, which reads the state.
    expect(status().textContent).toBe("");
    expect(screen.getByRole("main").className).toContain("bg-background");
    const cancel = screen.getByRole("button", { name: "キャンセル" });
    // Cancel is the grey secondary pill, as in the reference.
    expect(cancel.className).toContain("bg-accent");
    // No user counts, positions or wait-time estimates: the page contains no digits at all.
    expect(document.body.textContent).not.toMatch(/[0-9０-９]/);
    expect(document.body.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(visual()?.getAttribute("data-animation")).toBe("spin");
    expect(visual()?.getAttribute("aria-hidden")).toBe("true");
  });

  it("waiting → cancel: blocks repeat clicks, then announces and focuses the next action", async () => {
    renderPage();
    const cancel = screen.getByRole("button", { name: "キャンセル" });
    await userEvent.click(cancel);
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);

    const pending = screen.getByRole("button", { name: "キャンセル中…" });
    expect(pending.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(pending);
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);

    act(() => dispatch(cancelledEvent));
    expect(heading().textContent).toBe("さがすのをやめました");
    expect(status().textContent).toBe("さがすのをやめました");
    // Focus goes to the heading, so a repeated Enter/Space does not start a new search at once.
    expect(document.activeElement).toBe(heading());
    expect(visual()?.getAttribute("data-animation")).toBe("none");

    await userEvent.click(screen.getByRole("button", { name: "もう一度さがす" }));
    expect(handlers.onRetry).toHaveBeenCalledExactlyOnceWith("search");
    expect(heading().textContent).toBe("誰かをさがしてるよ");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "キャンセル" }));
  });

  it("waiting → expired: explains the timeout and offers search again or home", async () => {
    renderPage();
    act(() => dispatch(expiredEvent));
    expect(heading().textContent).toBe("今回は相手が見つかりませんでした");
    expect(status().textContent).toBe("今回は相手が見つかりませんでした");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "もう一度さがす" }));
    await userEvent.click(screen.getByRole("button", { name: "ホームへ" }));
    expect(handlers.onHome).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toMatch(/[0-9０-９]/);
  });

  it("waiting → match found: plays the short transition, then hands over to the chat", () => {
    vi.useFakeTimers();
    renderPage();
    act(() => dispatch(matchEvent));
    expect(heading().textContent).toBe("相手が見つかりました");
    expect(status().textContent).toBe("相手が見つかりました。チャットをはじめます。");
    expect(document.activeElement).toBe(heading());
    expect(screen.queryByRole("button")).toBeNull();
    expect(visual()?.getAttribute("data-animation")).toBe("pop");
    expect(MATCH_TRANSITION_FALLBACK_MS).toBeGreaterThanOrEqual(250);
    expect(MATCH_TRANSITION_FALLBACK_MS).toBeLessThanOrEqual(400);

    act(() => vi.advanceTimersByTime(MATCH_TRANSITION_FALLBACK_MS - 1));
    expect(handlers.onMatchTransitionEnd).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(handlers.onMatchTransitionEnd).toHaveBeenCalledExactlyOnceWith(MATCH_ID);
  });

  it("error: a full queue offers a retry in plain language", async () => {
    renderPage();
    act(() => dispatch(queueFull));
    expect(heading().textContent).toBe("いまは混み合っています");
    expect(status().textContent).toBe("いまは混み合っています");
    expect(document.body.textContent).not.toMatch(/queue_full|[0-9０-９]/);
    await userEvent.click(screen.getByRole("button", { name: "もう一度さがす" }));
    expect(handlers.onRetry).toHaveBeenCalledExactlyOnceWith("search");
  });

  it("error: tells the retry handler what recovery means for each kind", async () => {
    const cases = [
      ["session_expired", "もう一度はじめる", "verify"],
      ["session_replaced", "このタブで使う", "takeover"],
      ["unsupported_version", "再読み込みする", "reload"],
    ] as const;
    for (const [code, label, intent] of cases) {
      renderPage();
      act(() => dispatch(ev({ v, type: "error", code, fatal: true })));
      await userEvent.click(screen.getByRole("button", { name: label }));
      expect(handlers.onRetry).toHaveBeenCalledExactlyOnceWith(intent);
      cleanup();
    }
  });

  it("error: a failed join does not claim the connection was lost", () => {
    renderPage();
    act(() =>
      dispatch(
        ev({ v, type: "error", code: "internal_error", fatal: false, rejected: "queue.join" }),
      ),
    );
    expect(heading().textContent).toBe("うまくいきませんでした");
    expect(document.body.textContent).not.toContain("接続");
  });

  it("error: connection loss and emergency stop", () => {
    renderPage();
    act(() => dispatch({ type: "connection.lost" }));
    expect(heading().textContent).toBe("接続が切れました");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "もう一度さがす" }));
    cleanup();

    renderPage();
    act(() => dispatch(stopped));
    expect(heading().textContent).toBe("ただいま休止中です");
    // Maintenance: no retry, only home; focus lands on it.
    expect(screen.queryByRole("button", { name: "もう一度さがす" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "ホームへ" }));
  });

  it("reduced motion: the bubble stays still and the chat takes over without the transition", () => {
    reducedMotion = true;
    vi.useFakeTimers();
    renderPage();
    expect(visual()?.getAttribute("data-animation")).toBe("none");
    expect(visual()?.outerHTML).not.toMatch(/matching-(spin|pop)/);

    act(() => dispatch(matchEvent));
    expect(visual()?.getAttribute("data-animation")).toBe("none");
    expect(visual()?.outerHTML).not.toMatch(/matching-(spin|pop)/);
    expect(heading().textContent).toBe("相手が見つかりました");
    act(() => vi.advanceTimersByTime(0));
    expect(handlers.onMatchTransitionEnd).toHaveBeenCalledExactlyOnceWith(MATCH_ID);
  });
});

describe("matchTransitionMs", () => {
  afterEach(() => document.documentElement.style.removeProperty("--motion-match"));

  it("follows the --motion-match token and is 0 under reduced motion", () => {
    expect(matchTransitionMs(false)).toBe(MATCH_TRANSITION_FALLBACK_MS);
    document.documentElement.style.setProperty("--motion-match", "300ms");
    expect(matchTransitionMs(false)).toBe(300);
    document.documentElement.style.setProperty("--motion-match", "0.25s");
    expect(matchTransitionMs(false)).toBe(250);
    expect(matchTransitionMs(true)).toBe(0);
  });
});
