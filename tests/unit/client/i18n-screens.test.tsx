import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../../src/client/features/chat/chatState";
import { MessageList } from "../../../src/client/features/chat/MessageList";
import { ENDED_ACTIONS, ENDED_COPY } from "../../../src/client/features/ended/endedView";
import { APP_ERROR_COPY, ERROR_HOME_LABEL } from "../../../src/client/features/errors/errorView";
import { WAITING_COPY } from "../../../src/client/features/matching/copy";
import { BlockDialog } from "../../../src/client/features/safety/BlockDialog";
import { REPORT_COPY } from "../../../src/client/features/safety/copy";
import { ReportDialog } from "../../../src/client/features/safety/ReportDialog";
import { LocaleProvider } from "../../../src/client/i18n/locale";
import { ChatPage } from "../../../src/client/pages/ChatPage";
import { EndedPage } from "../../../src/client/pages/EndedPage";
import { ErrorPage } from "../../../src/client/pages/ErrorPage";
import { LandingPage } from "../../../src/client/pages/LandingPage";
import { WaitingPage } from "../../../src/client/pages/WaitingPage";

afterEach(cleanup);

const noop = () => {};
const JAPANESE = /[぀-ヿ一-鿿]/u;

function inEnglish(ui: ReactNode) {
  return render(<LocaleProvider initial="en">{ui}</LocaleProvider>);
}

describe("screens in English", () => {
  it("waiting screen", () => {
    inEnglish(
      <WaitingPage
        state={{ status: "waiting", cancelling: false }}
        onCancel={noop}
        onRetry={noop}
        onHome={noop}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Looking for someone…");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.queryByText(WAITING_COPY.title)).toBeNull();
    expect(document.body.textContent).not.toMatch(JAPANESE);
  });

  it("end screen", () => {
    inEnglish(
      <EndedPage
        reason="partner_left"
        requeue="ready"
        onSearchAgain={noop}
        onHome={noop}
        onBlock={noop}
        onReport={noop}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "The other person ended the chat",
    );
    expect(screen.getByRole("button", { name: "Search again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Report" })).toBeTruthy();
    expect(screen.queryByText(ENDED_COPY.partner_left.title)).toBeNull();
    expect(screen.queryByText(ENDED_ACTIONS.searchAgain)).toBeNull();
    expect(document.body.textContent).not.toMatch(JAPANESE);
  });

  it("error screen", () => {
    inEnglish(<ErrorPage kind="connection" onRetry={noop} onHome={noop} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Connection lost");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Home" })).toBeTruthy();
    expect(screen.queryByText(APP_ERROR_COPY.connection.title)).toBeNull();
    expect(screen.queryByText(ERROR_HOME_LABEL)).toBeNull();
    expect(document.body.textContent).not.toMatch(JAPANESE);
  });

  it("report dialog", async () => {
    inEnglish(<ReportDialog open onClose={noop} onSubmit={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Report this person?" });
    expect(screen.queryByRole("dialog", { name: REPORT_COPY.title })).toBeNull();
    expect(screen.getByRole("radio", { name: "Spam or advertising" })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Report" }));
    expect(screen.getByRole("alert").textContent).toBe("Please choose a reason for the report.");
    expect(dialog.textContent).not.toMatch(JAPANESE);
  });

  it("message list", () => {
    const messages = [
      { author: "partner", key: "p1", text: "hi", sentAt: 1 },
      { author: "own", key: "o1", clientMsgId: "c1", text: "hello", status: "sent", sentAt: 2 },
    ] as unknown as ChatMessage[];
    inEnglish(<MessageList messages={messages} partnerTyping onRetry={noop} />);
    expect(screen.getByRole("region", { name: "Conversation" })).toBeTruthy();
    expect(screen.getByText("Sent")).toBeTruthy();
    expect(screen.getByText("They're typing…")).toBeTruthy();
    expect(screen.getByText(/^Don't share your name/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(JAPANESE);
  });
});

// I18N-02: every screen complete in Korean, Simplified and Traditional Chinese, with nothing falling
// back to Japanese (kana) or English (Latin words other than the brand, keys and reaction names).
const KANA = /[぀-ヿ]/u;
const LATIN_ALLOWED = new Set([
  "chatpop",
  "ID",
  "Enter",
  "Shift",
  "Good",
  "Heart",
  "Laugh",
  "Celebrate",
  "POP",
  // THEME-01: the brand palette's name, kept in every language like the brand.
  "Acid",
  "Green",
]);

function expectNoFallback(text: string) {
  expect(text.match(new RegExp(KANA.source, "gu")) ?? []).toEqual([]);
  const latin = (text.match(/[A-Za-z]{2,}/g) ?? []).filter((word) => !LATIN_ALLOWED.has(word));
  expect(latin).toEqual([]);
}

describe.each(["ko", "zh-Hans", "zh-Hant"] as const)("screens in %s", (locale) => {
  const inLocale = (ui: ReactNode) =>
    render(<LocaleProvider initial={locale}>{ui}</LocaleProvider>);

  it("sets the document language", () => {
    inLocale(<p>.</p>);
    expect(document.documentElement.lang).toBe(locale);
  });

  it("landing, waiting, end and error screens", () => {
    for (const ui of [
      <LandingPage key="l" onStart={noop} />,
      <WaitingPage
        key="w"
        state={{ status: "waiting", cancelling: false }}
        onCancel={noop}
        onRetry={noop}
        onHome={noop}
      />,
      <WaitingPage
        key="x"
        state={{ status: "expired" }}
        onCancel={noop}
        onRetry={noop}
        onHome={noop}
      />,
      <EndedPage
        key="e"
        reason="blocked"
        requeue="cooldown"
        onSearchAgain={noop}
        onHome={noop}
        onBlock={noop}
        onReport={noop}
      />,
      <ErrorPage key="r" kind="replaced" onRetry={noop} onHome={noop} />,
    ]) {
      const view = inLocale(ui);
      // The landing page's language switch names each language in itself, so it is left out.
      const text = [...view.container.querySelectorAll("body *:not(option)")]
        .filter((el) => el.children.length === 0)
        .map((el) => el.textContent ?? "")
        .join(" ");
      expectNoFallback(text);
      view.unmount();
    }
  });

  it("chat screen with the menu, the report and block dialogs", async () => {
    const user = userEvent.setup();
    const view = inLocale(
      <ChatPage
        partner={{ nickname: "x", ageGroup: "20s", region: "KR", subdivision: "KR-11" }}
        messages={[]}
        partnerTyping
        onSend={noop}
        onRetry={noop}
        onTyping={noop}
        onLeave={noop}
        onNext={noop}
        onBlock={noop}
        onReport={noop}
      />,
    );
    const header = view.container.querySelector("header") as HTMLElement;
    await user.click(within(header).getAllByRole("button").at(-1) as HTMLElement);
    const withoutNickname = (view.container.textContent ?? "").replace(/\bx\b/, "");
    expectNoFallback(withoutNickname);
    expect(document.title).not.toMatch(KANA);
  });

  it("report and block dialogs", () => {
    for (const ui of [
      <ReportDialog key="r" open onClose={noop} onSubmit={vi.fn()} />,
      <BlockDialog key="b" open onClose={noop} onConfirm={noop} chatActive />,
    ]) {
      const view = inLocale(ui);
      expectNoFallback(screen.getByRole("dialog").textContent ?? "");
      view.unmount();
    }
  });
});
