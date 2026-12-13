import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ENDED_ACTIONS,
  ENDED_COPY,
  type EndReason,
  initialSafetyStatus,
  requeueReadyAt,
  SAFETY_SECTION_COPY,
} from "../../../src/client/features/ended/endedView";
import {
  BLOCK_COPY,
  REPORT_COPY,
  REPORT_REASON_LABELS,
  SAFETY_STATUS_COPY,
} from "../../../src/client/features/safety/copy";
import { EndedPage, type EndedPageProps } from "../../../src/client/pages/EndedPage";
import { LIMITS } from "../../../src/config/limits";
import { ChatEndedReasonSchema } from "../../../src/shared/schemas";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ALL_REASONS: EndReason[] = [...ChatEndedReasonSchema.options, "connection_lost"];

function setup(overrides: Partial<EndedPageProps> = {}) {
  const props: EndedPageProps = {
    reason: "partner_left",
    requeue: "ready",
    onSearchAgain: vi.fn(),
    onHome: vi.fn(),
    onBlock: vi.fn(),
    onReport: vi.fn(),
    ...overrides,
  };
  const view = render(<EndedPage {...props} />);
  const rerender = (next: Partial<EndedPageProps>) => {
    Object.assign(props, next);
    view.rerender(<EndedPage {...props} />);
  };
  return { props, rerender, user: userEvent.setup() };
}

const searchButton = () =>
  screen.getByRole("button", {
    name: new RegExp(`${ENDED_ACTIONS.searchAgain}|${ENDED_ACTIONS.joining}`),
  });
// The section is titled by its one line: the prompt, or why neither action is possible.
const safetySection = () =>
  screen.getByRole("region", {
    name: (name) => name === SAFETY_SECTION_COPY.title || name === SAFETY_SECTION_COPY.unavailable,
  });

describe("EndedPage: end reasons", () => {
  it.each(ALL_REASONS)("shows %s in plain words and focuses the heading", (reason) => {
    setup({ reason });
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe(ENDED_COPY[reason].title);
    expect(screen.getByText(ENDED_COPY[reason].body)).toBeTruthy();
    expect(document.activeElement).toBe(heading);
    expect(document.title).toBe(`${ENDED_COPY[reason].title} | chatpop`);
    expect(screen.getByRole("main").getAttribute("aria-labelledby")).toBe(heading.id);
  });

  it("covers every chat.ended reason of the protocol", () => {
    for (const reason of ChatEndedReasonSchema.options) {
      expect(ENDED_COPY[reason].title).toBeTruthy();
    }
  });

  it("never mentions blocking for the reasons the blocked side can receive", () => {
    for (const reason of ["partner_left", "partner_disconnected"] as const) {
      const { title, body } = ENDED_COPY[reason];
      expect(`${title}${body}`).not.toContain("ブロック");
    }
  });

  it("renders no internal identifiers or codes", () => {
    for (const reason of ALL_REASONS) {
      setup({ reason });
      const text = document.body.textContent ?? "";
      expect(text).not.toMatch(/[a-z]+_[a-z]+|[0-9a-f]{8}-[0-9a-f]{4}|\b\d{4}\b/);
      cleanup();
    }
  });
});

describe("EndedPage: search again and home", () => {
  it("does not start a new search by itself", () => {
    vi.useFakeTimers();
    const { props } = setup({ requeue: "ready" });
    act(() => vi.advanceTimersByTime(LIMITS.requeueCooldownMs * 10));
    expect(props.onSearchAgain).not.toHaveBeenCalled();
  });

  it("searches again on the primary CTA and goes home on the secondary one", async () => {
    const { props, user } = setup();
    await user.click(searchButton());
    expect(props.onSearchAgain).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: ENDED_ACTIONS.home }));
    expect(props.onHome).toHaveBeenCalledOnce();
  });

  it("blocks the CTA during the cooldown, explains why, and announces when it is ready", async () => {
    const { props, user, rerender } = setup({ requeue: "cooldown" });
    const button = searchButton();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const hint = document.getElementById(button.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(ENDED_ACTIONS.cooldown);
    // No countdown is shown.
    expect(document.body.textContent).not.toMatch(/\d+\s*秒/);
    await user.click(button);
    expect(props.onSearchAgain).not.toHaveBeenCalled();

    rerender({ requeue: "ready" });
    expect(searchButton().getAttribute("aria-disabled")).toBeNull();
    expect(screen.queryByText(ENDED_ACTIONS.cooldown)).toBeNull();
    // The hint's line stays (empty), so the screen does not jump when the cooldown ends.
    expect(hint?.isConnected).toBe(true);
    expect(hint?.textContent).toBe("");
    expect(searchButton().hasAttribute("aria-describedby")).toBe(false);
    const statuses = screen.getAllByRole("status").map((s) => s.textContent);
    expect(statuses).toContain(ENDED_ACTIONS.ready);
    await user.click(searchButton());
    expect(props.onSearchAgain).toHaveBeenCalledOnce();
  });

  it("shows progress and ignores repeated clicks while joining", async () => {
    const { props, user } = setup({ requeue: "joining" });
    const button = searchButton();
    expect(button.textContent).toBe(ENDED_ACTIONS.joining);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await user.click(button);
    expect(props.onSearchAgain).not.toHaveBeenCalled();
  });

  it("derives the cooldown end from LIMITS", () => {
    expect(requeueReadyAt(1_000)).toBe(1_000 + LIMITS.requeueCooldownMs);
  });
});

describe("EndedPage: report and block", () => {
  it("offers both after a chat that ran out of time (TIMER-02)", () => {
    setup({ reason: "expired" });
    expect(screen.getByRole("heading", { level: 1, name: ENDED_COPY.expired.title })).toBeTruthy();
    const section = safetySection();
    expect(within(section).getByRole("button", { name: SAFETY_SECTION_COPY.report })).toBeTruthy();
    expect(within(section).getByRole("button", { name: SAFETY_SECTION_COPY.block })).toBeTruthy();
  });

  it("offers both for the last partner by default", () => {
    setup({ reason: "partner_left" });
    const section = safetySection();
    expect(within(section).getByRole("button", { name: SAFETY_SECTION_COPY.report })).toBeTruthy();
    expect(within(section).getByRole("button", { name: SAFETY_SECTION_COPY.block })).toBeTruthy();
  });

  it("reports with a chosen reason through the report dialog", async () => {
    const { props, user } = setup();
    const opener = within(safetySection()).getByRole("button", {
      name: SAFETY_SECTION_COPY.report,
    });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: REPORT_COPY.title }) as HTMLDialogElement;
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.submit }));
    expect(props.onReport).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("radio", { name: REPORT_REASON_LABELS.hate_speech }));
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.submit }));
    expect(props.onReport).toHaveBeenCalledExactlyOnceWith("hate_speech");
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("does not report when the dialog is cancelled", async () => {
    const { props, user } = setup();
    await user.click(
      within(safetySection()).getByRole("button", { name: SAFETY_SECTION_COPY.report }),
    );
    const dialog = screen.getByRole("dialog", { name: REPORT_COPY.title });
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.cancel }));
    expect(props.onReport).not.toHaveBeenCalled();
  });

  it("blocks only after confirmation, without claiming the chat is still running", async () => {
    const { props, user } = setup();
    const opener = within(safetySection()).getByRole("button", { name: SAFETY_SECTION_COPY.block });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: BLOCK_COPY.title });
    // After the chat ended the partner is told nothing at all.
    expect(dialog.textContent).not.toContain(BLOCK_COPY.endsChat);
    expect(dialog.textContent).not.toContain(BLOCK_COPY.notRevealedActive);
    expect(dialog.textContent).toContain(BLOCK_COPY.notRevealedEnded);
    await user.click(within(dialog).getByRole("button", { name: BLOCK_COPY.cancel }));
    expect(props.onBlock).not.toHaveBeenCalled();

    await user.click(opener);
    await user.click(within(dialog).getByRole("button", { name: BLOCK_COPY.confirm }));
    expect(props.onBlock).toHaveBeenCalledOnce();
  });

  it("shows progress, then the result, and keeps focus in the section", async () => {
    const { props, user, rerender } = setup();
    const section = safetySection();
    const opener = within(section).getByRole("button", { name: SAFETY_SECTION_COPY.report });
    rerender({ reportStatus: "sending" });
    expect(opener.getAttribute("aria-disabled")).toBe("true");
    await user.click(opener);
    expect(screen.queryByRole("dialog")).toBeNull();
    const status = within(section).getByRole("status");
    expect(status.textContent).toBe(SAFETY_STATUS_COPY.reportSending);

    opener.focus();
    rerender({ reportStatus: "done" });
    expect(within(section).queryByRole("button", { name: SAFETY_SECTION_COPY.report })).toBeNull();
    expect(status.textContent).toBe(SAFETY_STATUS_COPY.reportDone);
    expect(document.activeElement).toBe(
      within(section).getByRole("heading", { name: SAFETY_SECTION_COPY.title }),
    );
    expect(props.onReport).not.toHaveBeenCalled();
  });

  it("lets a failed block be tried again", () => {
    setup({ blockStatus: "failed" });
    const section = safetySection();
    expect(within(section).getByRole("status").textContent).toBe(SAFETY_STATUS_COPY.blockFailed);
    const retry = within(section).getByRole("button", { name: SAFETY_SECTION_COPY.block });
    expect(retry.getAttribute("aria-disabled")).toBeNull();
  });

  it("after the user's own block, only reporting remains and the block is not repeated", () => {
    setup({ reason: "blocked" });
    const section = safetySection();
    expect(within(section).queryByRole("button", { name: SAFETY_SECTION_COPY.block })).toBeNull();
    expect(within(section).getByRole("button", { name: SAFETY_SECTION_COPY.report })).toBeTruthy();
    expect(within(section).getByRole("status").textContent).toBe("");
  });

  it("explains that neither is possible after the own connection was lost", () => {
    setup({ reason: "connection_lost" });
    const section = safetySection();
    expect(within(section).queryAllByRole("button")).toHaveLength(0);
    expect(section.textContent).toContain(SAFETY_SECTION_COPY.unavailable);
  });

  it("initial availability follows the end reason", () => {
    expect(initialSafetyStatus("left")).toEqual({ block: "available", report: "available" });
    expect(initialSafetyStatus("blocked")).toEqual({ block: "done", report: "available" });
    expect(initialSafetyStatus("connection_lost")).toEqual({
      block: "unavailable",
      report: "unavailable",
    });
  });
});
