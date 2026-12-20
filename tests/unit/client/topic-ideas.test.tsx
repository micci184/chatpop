import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../../../src/client/features/chat/Composer";
import { TOPIC_IDEAS } from "../../../src/client/features/icebreakers/ideas";
import { LocaleProvider } from "../../../src/client/i18n/locale";

// ICEBREAK-01: topic ideas in the composer. Nothing is ever sent without the user sending.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
  const onSend = vi.fn();
  const onTyping = vi.fn();
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  render(
    <LocaleProvider initial="ja">
      <Composer onSend={onSend} onTyping={onTyping} />
    </LocaleProvider>,
  );
  const input = screen.getByRole("textbox", { name: "メッセージ" }) as HTMLTextAreaElement;
  return { onSend, onTyping, fetchSpy, input, user: userEvent.setup() };
}

const trigger = () => screen.getByRole("button", { name: "話題のヒント" });
const card = () => screen.queryByRole("group", { name: "話題のヒント" });
const ideaText = () => card()?.querySelector("[data-topic-idea]")?.textContent ?? "";
const frame = () =>
  act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

describe("topic ideas in the composer", () => {
  it("opens a card with one idea; 'Use' fills the empty composer and sends nothing", async () => {
    const { onSend, onTyping, fetchSpy, input, user } = setup();
    expect(card()).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");

    await user.click(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    const idea = ideaText();
    expect(TOPIC_IDEAS.ja).toContain(idea);

    await user.click(screen.getByRole("button", { name: "使う" }));
    await frame();
    expect(input.value).toBe(idea);
    expect(document.activeElement).toBe(input);
    expect(onTyping).toHaveBeenLastCalledWith(true);
    expect(onSend).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    // With a draft, the button is gone: the field keeps its width and no idea can overwrite the draft.
    expect(screen.queryByRole("button", { name: "話題のヒント" })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // The user can edit it; it goes out only when they send, as a normal message.
    await user.type(input, "！{Enter}");
    expect(onSend).toHaveBeenCalledWith(`${idea}！`);
  });

  it("shuffles to a different idea each time", async () => {
    const { user } = setup();
    await user.click(trigger());
    let previous = ideaText();
    for (let i = 0; i < 10; i++) {
      await user.click(screen.getByRole("button", { name: "別のヒント" }));
      const next = ideaText();
      expect(next).not.toBe(previous);
      previous = next;
    }
  });

  it("closes with Escape and returns focus to the composer", async () => {
    const { onSend, input, user } = setup();
    trigger().focus();
    await user.keyboard("{Enter}");
    await frame();
    expect(card()).not.toBeNull();
    // Opened from the keyboard, focus moves into the card.
    expect(card()?.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    await frame();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("closes on an outside tap and when the trigger is pressed again", async () => {
    const { input, user } = setup();
    await user.click(trigger());
    await user.click(input);
    expect(card()).toBeNull();
    await user.click(trigger());
    await user.click(trigger());
    expect(card()).toBeNull();
  });

  it("hides the button as soon as the user types", async () => {
    const { input, user } = setup();
    await user.click(trigger());
    await user.type(input, "a");
    expect(card()).toBeNull();
    expect(screen.queryByRole("button", { name: "話題のヒント" })).toBeNull();
    await user.clear(input);
    expect(trigger()).toBeTruthy();
  });
});
