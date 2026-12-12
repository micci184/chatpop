import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Bubble, Button, Card, Dialog, Input, TextArea } from "../../../src/client/components";

afterEach(cleanup);

describe("Button", () => {
  it("renders a type=button with its label and runs onClick from the keyboard", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>はじめる</Button>);
    const button = screen.getByRole("button", { name: "はじめる" });
    expect(button.getAttribute("type")).toBe("button");

    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("is skipped by Tab and ignores clicks when disabled", async () => {
    const onClick = vi.fn();
    render(
      <>
        <Button disabled onClick={onClick}>
          Disabled
        </Button>
        <Button>Next</Button>
      </>,
    );
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Disabled" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("styles the primary CTA with tokens only", () => {
    render(<Button>CTA</Button>);
    const className = screen.getByRole("button").className;
    // Acid Green with charcoal text (docs/design-guidelines.md).
    expect(className).toContain("bg-brand");
    expect(className).toContain("text-on-brand");
    expect(className).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});

describe("Card", () => {
  it("renders children inside the requested element", () => {
    render(
      <Card as="section" aria-label="card">
        内容
      </Card>,
    );
    const card = screen.getByRole("region", { name: "card" });
    expect(card.tagName).toBe("SECTION");
    expect(card.textContent).toBe("内容");
  });
});

describe("Bubble", () => {
  it("renders message text as plain text, never as HTML", () => {
    const { container } = render(
      <Bubble author="partner" text={'<img src=x onerror="alert(1)"><b>hi</b>'} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)"><b>hi</b>');
  });

  it("announces the author in text so color is not the only cue", () => {
    const { container: own } = render(<Bubble author="own" text="hello" />);
    expect(own.textContent).toBe("あなた: hello");
    cleanup();
    const { container: partner } = render(<Bubble author="partner" text="hello" />);
    expect(partner.textContent).toBe("相手: hello");
  });
});

describe("Input / TextArea", () => {
  it("labels the control and links hint and error text", async () => {
    render(<Input label="名前" hint="補足" error="必須です" />);
    const input = screen.getByRole("textbox", { name: "名前" });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const describedBy = input.getAttribute("aria-describedby")?.split(" ") ?? [];
    const texts = describedBy.map((id) => document.getElementById(id)?.textContent);
    expect(texts).toEqual(["補足", "必須です"]);

    await userEvent.click(screen.getByText("名前"));
    expect(document.activeElement).toBe(input);
  });

  it("is not marked invalid without an error and accepts typing", async () => {
    render(<TextArea label="メッセージ" />);
    const textarea = screen.getByRole("textbox", { name: "メッセージ" });
    expect(textarea.hasAttribute("aria-invalid")).toBe(false);
    expect(textarea.hasAttribute("aria-describedby")).toBe(false);
    await userEvent.type(textarea, "こんにちは");
    expect((textarea as HTMLTextAreaElement).value).toBe("こんにちは");
  });
});

function DialogHarness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>開く</Button>
      <Dialog
        open={open}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
        title="終了しますか？"
        description="戻れません。"
        actions={<Button onClick={() => setOpen(false)}>閉じる</Button>}
      />
    </>
  );
}

describe("Dialog", () => {
  it("opens as a labelled modal and closes on Escape (cancel)", async () => {
    const onClose = vi.fn();
    render(<DialogHarness onClose={onClose} />);
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "開く" }));
    const dialog = screen.getByRole("dialog", { name: "終了しますか？" }) as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      document.getElementById(dialog.getAttribute("aria-describedby") ?? "")?.textContent,
    ).toBe("戻れません。");

    // Browsers turn Escape on a modal <dialog> into a cancelable `cancel` event; happy-dom does
    // not, so dispatch that event directly to exercise the component's handling of it.
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
  });

  it("closes from an action button", async () => {
    render(<DialogHarness />);
    await userEvent.click(screen.getByRole("button", { name: "開く" }));
    const dialog = screen.getByRole("dialog") as HTMLDialogElement;
    await userEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(dialog.open).toBe(false);
  });

  it("returns focus to the opener after closing", async () => {
    render(<DialogHarness />);
    const opener = screen.getByRole("button", { name: "開く" });
    await userEvent.click(opener);
    await userEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(document.activeElement).toBe(opener);
  });

  it("reports a native close so it can be reopened", async () => {
    const onClose = vi.fn();
    render(<DialogHarness onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "開く" }));
    const dialog = screen.getByRole("dialog") as HTMLDialogElement;

    // e.g. the browser's close watcher closing the dialog without a cancelable `cancel`.
    act(() => dialog.close());
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "開く" }));
    expect(dialog.open).toBe(true);
  });

  it("closes on a backdrop click but not on a drag that starts inside the content", async () => {
    const onClose = vi.fn();
    render(<DialogHarness onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "開く" }));
    const dialog = screen.getByRole("dialog") as HTMLDialogElement;

    fireEvent.pointerDown(screen.getByText("戻れません。"));
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog.open).toBe(true);

    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
  });
});
