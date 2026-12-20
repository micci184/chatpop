import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Logo } from "../../../src/client/components";
import {
  resetThemeForTests,
  setThemeChoice,
  THEME_STORAGE_KEY,
} from "../../../src/client/features/theme/preference";
import { ThemeSettings } from "../../../src/client/features/theme/ThemeSettings";
import { LocaleProvider } from "../../../src/client/i18n/locale";
import { ChatPage } from "../../../src/client/pages/ChatPage";
import { BRANDING } from "../../../src/config/branding";

// THEME-01: switching the theme applies at once and keeps the chat.

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  resetThemeForTests();
});

describe("theme switching", () => {
  it("switches mid-chat from the menu without losing the draft or leaving", async () => {
    const user = userEvent.setup();
    const onLeave = vi.fn();
    const onSend = vi.fn();
    render(
      <LocaleProvider initial="ja">
        <ChatPage
          messages={[]}
          partnerTyping={false}
          onSend={onSend}
          onRetry={() => {}}
          onTyping={() => {}}
          onLeave={onLeave}
          onNext={() => {}}
          onBlock={() => {}}
          onReport={() => {}}
        />
      </LocaleProvider>,
    );
    const input = screen.getByRole("textbox", { name: "メッセージ" }) as HTMLTextAreaElement;
    await user.type(input, "draft-k8m");

    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("button", { name: "テーマ" }));
    const dialog = screen.getByRole("dialog", { name: "テーマ" });
    const group = within(dialog).getByRole("group", { name: "テーマ" });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("value")),
    ).toEqual(["device", "acid-green", "dark", "sand", "mist"]);
    expect(
      (within(group).getByRole("radio", { name: "Acid Green（標準）" }) as HTMLInputElement)
        .checked,
    ).toBe(true);

    await user.click(within(group).getByRole("radio", { name: "ダーク" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('{"v":1,"theme":"dark"}');
    await user.click(within(dialog).getByRole("button", { name: "閉じる" }));

    expect(input.value).toBe("draft-k8m");
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("shows the current choice on the top page row and changes it from the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <LocaleProvider initial="ja">
        <ThemeSettings />
      </LocaleProvider>,
    );
    const row = screen.getByRole("button", { name: /^テーマ/ });
    expect(row.textContent).toContain("Acid Green（標準）");
    row.focus();
    await user.keyboard("{Enter}");
    const radio = screen.getByRole("radio", { name: "Acid Green（標準）" });
    radio.focus();
    await user.keyboard("{ArrowDown}");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(row.textContent).toContain("ダーク");
  });

  it("uses the dark logo on a dark theme only", () => {
    render(<Logo />);
    const logo = screen.getByRole("img", { name: BRANDING.name });
    expect(logo.getAttribute("src")).toBe(BRANDING.logo.src);
    act(() => setThemeChoice("dark"));
    expect(screen.getByRole("img", { name: BRANDING.name }).getAttribute("src")).toBe(
      BRANDING.logo.darkSrc,
    );
    act(() => setThemeChoice("sand"));
    expect(screen.getByRole("img", { name: BRANDING.name }).getAttribute("src")).toBe(
      BRANDING.logo.src,
    );
  });
});
