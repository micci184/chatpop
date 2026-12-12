import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockDialog } from "../../../src/client/features/safety/BlockDialog";
import {
  BLOCK_COPY,
  REPORT_COPY,
  REPORT_REASON_LABELS,
  REPORT_RETENTION_DAYS,
} from "../../../src/client/features/safety/copy";
import { ReportDialog } from "../../../src/client/features/safety/ReportDialog";
import { LIMITS } from "../../../src/config/limits";
import { ReportReasonSchema } from "../../../src/shared/schemas";
import type { ReportReason } from "../../../src/shared/types";

afterEach(cleanup);

/** Opens the dialog from a button, like the chat menu and the end screen do. */
function ReportHarness({ onSubmit }: { onSubmit: (reason: ReportReason) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <ReportDialog
        open={open}
        onClose={() => setOpen(false)}
        onSubmit={(reason) => {
          setOpen(false);
          onSubmit(reason);
        }}
      />
    </>
  );
}

async function openReport() {
  const onSubmit = vi.fn();
  const user = userEvent.setup();
  render(<ReportHarness onSubmit={onSubmit} />);
  await user.click(screen.getByRole("button", { name: "open" }));
  const dialog = screen.getByRole("dialog", { name: REPORT_COPY.title }) as HTMLDialogElement;
  return { user, onSubmit, dialog };
}

describe("ReportDialog", () => {
  it("offers every protocol report reason, in enum order, in a labelled group", async () => {
    const { dialog } = await openReport();
    expect(dialog.open).toBe(true);
    const group = within(dialog).getByRole("group", { name: REPORT_COPY.legend });
    const radios = within(group).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => r.value)).toEqual(ReportReasonSchema.options);
    for (const reason of ReportReasonSchema.options) {
      expect(within(group).getByRole("radio", { name: REPORT_REASON_LABELS[reason] })).toBeTruthy();
    }
    expect(radios.every((r) => !r.checked)).toBe(true);
  });

  it("says exactly what a report stores, for how long, and does not overstate it", async () => {
    const { dialog } = await openReport();
    const disclosure = within(dialog).getByRole("region", { name: REPORT_COPY.disclosureTitle });
    const text = disclosure.textContent ?? "";
    // Every stored field (docs/architecture.md "Blocks and reports") and that bodies are not stored.
    expect(text).toContain("選んだ理由");
    expect(text).toContain("どの会話についての通報か");
    expect(text).toContain("匿名セッションの内部ID");
    expect(text).toContain("会話の本文は記録されません");
    // The retention period comes from the server's limit, not from a hard-coded number.
    expect(REPORT_RETENTION_DAYS * 24 * 60 * 60_000).toBe(LIMITS.reportTtlMs);
    expect(text).toContain(`${REPORT_RETENTION_DAYS}日後に自動で削除`);
    expect(text).toContain("プライバシーポリシー");
    // A report is not treated as established fact and promises no outcome.
    expect(text).toContain("事実かどうかを確かめるものではありません");
    expect(text).toContain("相手に伝わることはありません");
  });

  it("requires a reason: shows an alert, focuses the first choice and sends nothing", async () => {
    const { user, onSubmit, dialog } = await openReport();
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.submit }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("alert").textContent).toBe(REPORT_COPY.required);
    const first = within(dialog).getAllByRole("radio")[0];
    expect(document.activeElement).toBe(first);
    expect(dialog.open).toBe(true);

    await user.click(within(dialog).getByRole("radio", { name: REPORT_REASON_LABELS.harassment }));
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("submits the chosen reason and closes", async () => {
    const { user, onSubmit, dialog } = await openReport();
    await user.click(within(dialog).getByRole("radio", { name: REPORT_REASON_LABELS.spam }));
    await user.click(within(dialog).getByRole("radio", { name: REPORT_REASON_LABELS.other }));
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.submit }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("other");
    expect(dialog.open).toBe(false);
  });

  it("works from the keyboard alone", async () => {
    const { user, onSubmit, dialog } = await openReport();
    within(dialog).getAllByRole("radio")[0]?.focus();
    await user.keyboard(" ");
    expect(
      (within(dialog).getByRole("radio", { name: REPORT_REASON_LABELS.spam }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    within(dialog).getByRole("button", { name: REPORT_COPY.submit }).focus();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("spam");
  });

  it("cancel and Escape (cancel event) close without sending, and the choice resets on reopen", async () => {
    const { user, onSubmit, dialog } = await openReport();
    await user.click(within(dialog).getByRole("radio", { name: REPORT_REASON_LABELS.spam }));
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.cancel }));
    expect(dialog.open).toBe(false);

    await user.click(screen.getByRole("button", { name: "open" }));
    expect(
      (within(dialog).getAllByRole("radio") as HTMLInputElement[]).every((r) => !r.checked),
    ).toBe(true);
    // happy-dom does not turn Escape into the dialog's `cancel` event; dispatch it (see components.test).
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog.open).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("BlockDialog", () => {
  function renderBlock(chatActive: boolean) {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<BlockDialog open chatActive={chatActive} onClose={onClose} onConfirm={onConfirm} />);
    const dialog = screen.getByRole("dialog", { name: BLOCK_COPY.title });
    return { onConfirm, onClose, dialog, user: userEvent.setup() };
  }

  it("explains that a block is session-limited, can be evaded and is not revealed", () => {
    const { dialog } = renderBlock(false);
    const text = dialog.textContent ?? "";
    expect(text).toContain("匿名セッションのあいだだけ");
    expect(text).toContain("マッチしにくくなります");
    expect(text).toContain("すり抜けられます");
    expect(text).toContain("完全に防げるわけではありません");
    expect(text).not.toContain("マッチしなくなります");
    // From the end screen the partner receives nothing, so no "partner sees …" claim.
    expect(text).toContain(BLOCK_COPY.notRevealedEnded);
    expect(text).not.toContain(BLOCK_COPY.notRevealedActive);
    expect(text).not.toContain(BLOCK_COPY.endsChat);
  });

  it("during a chat, says that blocking ends it and the partner only sees an ordinary end", () => {
    const { dialog } = renderBlock(true);
    expect(dialog.textContent).toContain(BLOCK_COPY.endsChat);
    expect(dialog.textContent).toContain(BLOCK_COPY.notRevealedActive);
  });

  it("confirms or cancels through callbacks only", async () => {
    const { user, dialog, onConfirm, onClose } = renderBlock(false);
    await user.click(within(dialog).getByRole("button", { name: BLOCK_COPY.cancel }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: BLOCK_COPY.confirm }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
