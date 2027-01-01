import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/client/App";
import type { ChatMessage } from "../../../src/client/features/chat/chatState";
import { CHAT_DOCUMENT_TITLE } from "../../../src/client/features/chat/copy";
import {
  ENDED_COPY,
  type EndReason,
  type RequeueStatus,
} from "../../../src/client/features/ended/endedView";
import { APP_ERROR_COPY, type AppErrorKind } from "../../../src/client/features/errors/errorView";
import { CONTACT_PAGE, PRIVACY, TERMS } from "../../../src/client/features/legal/content";
import type {
  MatchingErrorKind,
  MatchingViewState,
} from "../../../src/client/features/matching/matchingState";
import type { SafetyActionStatus } from "../../../src/client/features/safety/status";
import type {
  TurnstileApi,
  TurnstileRenderOptions,
} from "../../../src/client/features/turnstile/loadTurnstile";
import { useScreenFocus } from "../../../src/client/hooks/useScreenFocus";
import { ChatPage } from "../../../src/client/pages/ChatPage";
import { EndedPage } from "../../../src/client/pages/EndedPage";
import { ErrorPage } from "../../../src/client/pages/ErrorPage";
import { LandingPage } from "../../../src/client/pages/LandingPage";
import { LegalPage } from "../../../src/client/pages/LegalPage";
import { PassportPage } from "../../../src/client/pages/PassportPage";
import { PassportSettingsPage } from "../../../src/client/pages/PassportSettingsPage";
import { WaitingPage } from "../../../src/client/pages/WaitingPage";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import type { ClientMessageId, MatchId } from "../../../src/shared/types";
import { expectNoAxeViolations } from "./axe";
import { FakeWebSocket } from "./fake-socket";

/*
 * Cross-screen accessibility checks (issue #17, docs/accessibility.md): axe on every screen, state
 * and dialog; keyboard operation; focus on screen change. Screen-specific behaviour stays in the
 * screens' own test files.
 */

const noop = () => {};
const MATCH_ID = "3f2b8c1e-5d4a-4f6b-9c7d-1a2b3c4d5e6f" as MatchId;

function installTurnstile() {
  const widgets: TurnstileRenderOptions[] = [];
  const api: TurnstileApi = {
    render: vi.fn((_el: HTMLElement, options: TurnstileRenderOptions) => {
      widgets.push(options);
      return `w${widgets.length}`;
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  window.turnstile = api;
  return widgets;
}

let widgets: TurnstileRenderOptions[];

beforeEach(() => {
  // Mirrors index.html (`<html lang="ja">`); happy-dom starts without it.
  document.documentElement.lang = "ja";
  document.title = "chatpop";
  window.history.replaceState(null, "", "/");
  widgets = installTurnstile();
  // `POST /api/session` succeeds (the human check itself is covered in turnstile.test.tsx).
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify({ v: PROTOCOL_VERSION, sessionExpiresAt: Date.now() + 1 }), {
          status: 201,
        }),
    ),
  );
});
afterEach(() => {
  cleanup();
  delete window.turnstile;
  vi.unstubAllGlobals();
});

const messages: ChatMessage[] = [
  { author: "partner", key: "p1", text: "こんにちは！", sentAt: 1 },
  {
    author: "own",
    key: "o1",
    clientMsgId: "c1" as ClientMessageId,
    text: "やあ",
    status: "sent",
    sentAt: 2,
  },
  {
    author: "own",
    key: "o2",
    clientMsgId: "c2" as ClientMessageId,
    text: "送れなかった",
    status: "failed",
    failure: "error",
    canRetry: true,
  },
  { author: "own", key: "o3", clientMsgId: "c3" as ClientMessageId, text: "…", status: "sending" },
];

function chat(props: Partial<Parameters<typeof ChatPage>[0]> = {}) {
  return (
    <ChatPage
      messages={messages}
      partnerTyping
      onSend={noop}
      onRetry={noop}
      onTyping={noop}
      onLeave={noop}
      onNext={() => {}}
      onBlock={noop}
      onReport={noop}
      {...props}
    />
  );
}

function ended(reason: EndReason, requeue: RequeueStatus = "ready", status?: SafetyActionStatus) {
  return (
    <EndedPage
      reason={reason}
      requeue={requeue}
      onSearchAgain={noop}
      onHome={noop}
      onBlock={noop}
      onReport={noop}
      blockStatus={status}
      reportStatus={status}
    />
  );
}

function waiting(state: MatchingViewState) {
  return <WaitingPage state={state} onCancel={noop} onRetry={noop} onHome={noop} />;
}

const MATCHING_ERRORS: MatchingErrorKind[] = [
  "busy",
  "rate_limited",
  "session",
  "replaced",
  "outdated",
  "unavailable",
  "connection",
  "failed",
];
const END_REASONS = Object.keys(ENDED_COPY) as EndReason[];
const ERROR_KINDS = Object.keys(APP_ERROR_COPY) as AppErrorKind[];

describe("axe: no violations on any screen", () => {
  const cases: [string, () => ReactNode][] = [
    ["landing", () => <LandingPage onStart={noop} />],
    ["terms", () => <LegalPage document={TERMS} />],
    ["privacy", () => <LegalPage document={PRIVACY} />],
    ["contact", () => <LegalPage document={CONTACT_PAGE} />],
    ["waiting", () => waiting({ status: "waiting", cancelling: false })],
    ["waiting (cancelling)", () => waiting({ status: "waiting", cancelling: true })],
    ["waiting (cancelled)", () => waiting({ status: "cancelled" })],
    ["waiting (expired)", () => waiting({ status: "expired" })],
    [
      "waiting (matched)",
      () => waiting({ status: "matched", matchId: MATCH_ID, cancelRequested: false }),
    ],
    ...MATCHING_ERRORS.map((kind): [string, () => ReactNode] => [
      `waiting (error ${kind})`,
      () => waiting({ status: "error", kind }),
    ]),
    ["chat (empty)", () => chat({ messages: [], partnerTyping: false })],
    ["chat (messages, typing)", () => chat()],
    [
      "chat (report sending, block failed)",
      () => chat({ reportStatus: "sending", blockStatus: "failed" }),
    ],
    ...END_REASONS.map((reason): [string, () => ReactNode] => [
      `ended (${reason})`,
      () => ended(reason),
    ]),
    ["ended (cooldown)", () => ended("partner_left", "cooldown")],
    ["ended (joining)", () => ended("left", "joining")],
    ["ended (safety sending)", () => ended("left", "ready", "sending")],
    ["ended (safety failed)", () => ended("left", "ready", "failed")],
    ["ended (safety done)", () => ended("left", "ready", "done")],
    ...ERROR_KINDS.map((kind): [string, () => ReactNode] => [
      `error (${kind})`,
      () => <ErrorPage kind={kind} onRetry={noop} onHome={noop} />,
    ]),
    [
      "error (retry waiting)",
      () => <ErrorPage kind="busy" onRetry={noop} onHome={noop} retryAvailable={false} />,
    ],
  ];

  it.each(cases)("%s", async (_name, ui) => {
    render(ui());
    await expectNoAxeViolations();
  });

  it("landing with the human check running and failed", async () => {
    const user = userEvent.setup();
    render(
      <LandingPage
        onStart={noop}
        verification={{
          siteKey: "test-key",
          createSession: async () => ({ ok: false, error: "failed" }),
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "はじめる" }));
    await expectNoAxeViolations();
    await act(async () => {
      widgets.at(-1)?.callback?.("token");
    });
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
    await expectNoAxeViolations();
  });

  it("landing without a sitekey (check unavailable)", async () => {
    const user = userEvent.setup();
    render(<LandingPage onStart={noop} verification={{ siteKey: null }} />);
    await user.click(screen.getByRole("button", { name: "はじめる" }));
    await expectNoAxeViolations();
  });

  it("App flow: the waiting screen after the human check", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    render(<App path="/" />);
    await user.click(screen.getByRole("button", { name: "はじめる" }));
    await act(async () => {
      widgets.at(-1)?.callback?.("token");
    });
    await expectNoAxeViolations();
  });
});

describe("axe: dialogs and menus", () => {
  it("chat end menu and every dialog opened from it", async () => {
    const user = userEvent.setup();
    render(chat());
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await expectNoAxeViolations();

    for (const [entry, title] of [
      ["会話を終了する", "会話を終了しますか？"],
      ["この相手をブロック", /ブロック/],
      [/通報する/, /通報/],
    ] as const) {
      if (screen.getByRole("button", { name: "メニュー" }).getAttribute("aria-expanded") !== "true")
        await user.click(screen.getByRole("button", { name: "メニュー" }));
      await user.click(screen.getByRole("button", { name: entry }));
      const dialog = screen.getByRole("dialog", { name: title });
      await expectNoAxeViolations();
      escapeDialog(dialog);
      expect(dialog.hasAttribute("open")).toBe(false);
    }
  });

  it.each([
    ["sending", "sending"],
    ["done", "done"],
    ["sending", "done"],
  ] as const)("chat menu with report %s and block %s (disabled entries)", async (report, block) => {
    const user = userEvent.setup();
    render(chat({ reportStatus: report, blockStatus: block }));
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    const disabled = document.querySelectorAll('[aria-disabled="true"]');
    expect(disabled.length).toBeGreaterThanOrEqual(2);
    await expectNoAxeViolations();
  });

  it("chat report and block dialogs after a failed attempt", async () => {
    const user = userEvent.setup();
    render(chat({ reportStatus: "failed", blockStatus: "failed" }));
    for (const entry of ["この相手をブロック", "通報する"]) {
      await user.click(screen.getByRole("button", { name: "メニュー" }));
      await user.click(screen.getByRole("button", { name: entry }));
      const dialog = document.querySelector<HTMLElement>("dialog[open]");
      expect(dialog).not.toBeNull();
      await expectNoAxeViolations();
      if (dialog) escapeDialog(dialog);
    }
  });

  it("chat composer with an error and the length counter", async () => {
    render(chat());
    const input = screen.getByRole("textbox", { name: "メッセージ" });
    fireEvent.change(input, { target: { value: "あ".repeat(501) } });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    await expectNoAxeViolations();
  });

  it("report dialog with the missing-reason error", async () => {
    const user = userEvent.setup();
    render(ended("partner_left"));
    await user.click(screen.getByRole("button", { name: "通報" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /送信|通報する/ }));
    within(dialog).getByRole("alert");
    await expectNoAxeViolations();
  });

  it("block dialog on the end screen", async () => {
    const user = userEvent.setup();
    render(ended("partner_left"));
    await user.click(screen.getByRole("button", { name: "ブロック" }));
    expect(screen.getByRole("dialog").hasAttribute("open")).toBe(true);
    await expectNoAxeViolations();
  });
});

describe("one h1 and a document title on every screen", () => {
  const cases: [string, ReactNode, string | RegExp][] = [
    ["landing", <LandingPage key="l" onStart={noop} />, "chatpop"],
    ["terms", <LegalPage key="t" document={TERMS} />, "利用規約 | chatpop"],
    ["privacy", <LegalPage key="p" document={PRIVACY} />, "プライバシーポリシー | chatpop"],
    ["contact", <LegalPage key="c" document={CONTACT_PAGE} />, "お問い合わせ | chatpop"],
    ["waiting", waiting({ status: "waiting", cancelling: false }), / \| chatpop$/],
    ["chat", chat(), CHAT_DOCUMENT_TITLE],
    ["ended", ended("left"), `${ENDED_COPY.left.title} | chatpop`],
    [
      "error",
      <ErrorPage key="e" kind="busy" onRetry={noop} onHome={noop} />,
      `${APP_ERROR_COPY.busy.title} | chatpop`,
    ],
  ];

  it.each(cases)("%s", (_name, ui, title) => {
    render(ui);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(document.title).toMatch(title);
  });
});

/** Renders real screens behind the shell's focus hook and switches between them. */
function ScreenSwitcher({ screens }: { screens: Record<string, ReactNode> }) {
  const names = Object.keys(screens);
  const [index, setIndex] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const name = names[index] ?? "";
  useScreenFocus(container, name);
  return (
    <>
      <button type="button" onClick={() => setIndex((i) => (i + 1) % names.length)}>
        next screen
      </button>
      <div ref={container}>{screens[name]}</div>
    </>
  );
}

/** One screen behind the hook, re-rendered with new props. */
function Rerendering({ cancelling }: { cancelling: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  useScreenFocus(container, "waiting");
  return <div ref={container}>{waiting({ status: "waiting", cancelling })}</div>;
}

describe("focus on screen change", () => {
  it("moves focus to the new screen's h1 for every flow screen, in order", async () => {
    const user = userEvent.setup();
    render(
      <ScreenSwitcher
        screens={{
          landing: <LandingPage onStart={noop} />,
          waiting: waiting({ status: "waiting", cancelling: false }),
          chat: chat(),
          ended: ended("partner_left"),
          error: <ErrorPage kind="connection" onRetry={noop} onHome={noop} />,
          back: <LandingPage onStart={noop} />,
        }}
      />,
    );
    // Initial load keeps the browser's focus.
    expect(document.activeElement).toBe(document.body);
    for (let i = 0; i < 5; i += 1) {
      await user.click(screen.getByRole("button", { name: "next screen" }));
      const heading = screen.getByRole("heading", { level: 1 });
      expect(document.activeElement).toBe(heading);
      // Focusable by script only: never an extra Tab stop.
      expect(heading.getAttribute("tabindex")).toBe("-1");
    }
  });

  it("does not move focus when the same screen re-renders with new props", () => {
    const view = render(<Rerendering cancelling={false} />);
    const cancel = screen.getByRole("button", { name: "キャンセル" });
    cancel.focus();
    view.rerender(<Rerendering cancelling />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "キャンセル中…" }));
    expect(document.activeElement).toBe(cancel);
  });

  it("the App shell focuses the next screen's heading after the landing CTA", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    render(<App path="/" />);
    await user.click(screen.getByRole("button", { name: "はじめる" }));
    await act(async () => {
      widgets.at(-1)?.callback?.("token");
    });
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(document.title).toMatch(/ \| chatpop$/);
  });
});

/**
 * Browsers turn Escape on a modal <dialog> into a cancelable `cancel` event; happy-dom does not,
 * so dispatch it (as in components.test.tsx).
 */
function escapeDialog(dialog: HTMLElement) {
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
}

/**
 * `user.tab()` as a browser does it: `[hidden]` content and a closed <dialog> are `display: none`,
 * so their buttons are not Tab stops. happy-dom has no UA stylesheet, so skip them here.
 */
async function tab(user: ReturnType<typeof userEvent.setup>) {
  await user.tab();
  const skip = "dialog:not([open]), [hidden]";
  for (let i = 0; i < 20 && document.activeElement?.closest(skip); i += 1) {
    await user.tab();
  }
}

describe("keyboard operation", () => {
  it("landing: language, profile fields, start, the Passport entry, match alerts, translation, theme, share, then the footer links, in reading order", async () => {
    const user = userEvent.setup();
    render(<LandingPage onStart={noop} />);
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "日本語 (表示言語)" }));
    for (const name of ["ニックネーム", "年代", "国・地域"]) {
      await tab(user);
      expect(document.activeElement).toBe(screen.getByLabelText(name));
    }
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "はじめる" }));
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("link", { name: /POP Passport/ }));
    await tab(user);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /^相手が見つかったときのお知らせ/ }),
    );
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^翻訳/ }));
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^テーマ/ }));
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /chatpopをシェア/ }));
    for (const name of ["利用規約", "プライバシーポリシー"]) {
      await tab(user);
      expect(document.activeElement?.textContent).toBe(name);
    }
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "お問い合わせ" }));
  });

  it("legal page: the visible link home, then the other pages, then home", async () => {
    const user = userEvent.setup();
    render(<LegalPage document={TERMS} />);
    await tab(user);
    expect(document.activeElement).toBe(
      screen.getAllByRole("link", { name: "トップページへ戻る" })[0],
    );
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "プライバシーポリシー" }));
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "お問い合わせ" }));
    await tab(user);
    expect(document.activeElement).toBe(
      screen.getAllByRole("link", { name: "トップページへ戻る" })[1],
    );
  });

  it("waiting: cancel is reachable and works with Enter", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <WaitingPage
        state={{ status: "waiting", cancelling: false }}
        onCancel={onCancel}
        onRetry={noop}
        onHome={noop}
      />,
    );
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "キャンセル" }));
    await user.keyboard("{Enter}");
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("chat: Next, menu, conversation, retry, composer and send; Escape closes the menu", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(chat({ onSend }));
    const menu = screen.getByRole("button", { name: "メニュー" });

    // Header order (UI-08): partner (not focusable) → Next → time (#103) → ⋯.
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "次の相手をさがす" }));
    await tab(user);
    expect(document.activeElement).toBe(menu);
    await user.keyboard("{Enter}");
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "会話を終了する" }));
    await user.keyboard("{Escape}");
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menu);

    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "会話" }));
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "再送信" }));
    // ICEBREAK-01: the topic idea button sits in the composer pill, before the field, while the draft is empty.
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "話題のヒント" }));
    await tab(user);
    const input = screen.getByRole("textbox", { name: "メッセージ" });
    expect(document.activeElement).toBe(input);
    await user.keyboard("hello{Enter}");
    expect(onSend).toHaveBeenCalledWith("hello");
  });

  it("chat: tabbing out of the open menu closes it", async () => {
    const user = userEvent.setup();
    render(chat());
    const menu = screen.getByRole("button", { name: "メニュー" });
    await user.click(menu);
    await tab(user);
    await tab(user);
    await tab(user);
    await tab(user);
    // Past the last entry: focus leaves the menu, which closes.
    await tab(user);
    expect(menu.getAttribute("aria-expanded")).toBe("false");
  });

  it("chat: the leave dialog keeps focus inside, Escape cancels and returns focus", async () => {
    const user = userEvent.setup();
    const onLeave = vi.fn();
    render(chat({ onLeave }));
    const menu = screen.getByRole("button", { name: "メニュー" });
    await user.click(menu);
    await user.click(screen.getByRole("button", { name: "会話を終了する" }));
    const dialog = screen.getByRole("dialog", { name: "会話を終了しますか？" });
    expect(dialog.hasAttribute("open")).toBe(true);
    escapeDialog(dialog);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(menu);
  });

  it("ended: search again, home, report and block in order; dialogs work by keyboard", async () => {
    const user = userEvent.setup();
    const onReport = vi.fn();
    render(
      <EndedPage
        reason="partner_left"
        requeue="ready"
        onSearchAgain={noop}
        onHome={noop}
        onBlock={noop}
        onReport={onReport}
      />,
    );
    // The page focuses its heading on mount; Tab continues from there.
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "もう一度さがす" }));
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "ホームへ" }));
    await tab(user);
    const report = screen.getByRole("button", { name: "通報" });
    expect(document.activeElement).toBe(report);
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "ブロック" }));

    await user.click(report);
    const dialog = screen.getByRole("dialog");
    const radios = within(dialog).getAllByRole("radio");
    radios[0]?.focus();
    await user.keyboard(" ");
    expect((radios[0] as HTMLInputElement | undefined)?.checked).toBe(true);
    escapeDialog(dialog);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(report);
  });

  it("error: retry then home", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<ErrorPage kind="connection" onRetry={onRetry} onHome={noop} />);
    await tab(user);
    const retry = screen.getAllByRole("button")[0];
    expect(document.activeElement).toBe(retry);
    await user.keyboard("{Enter}");
    expect(onRetry).toHaveBeenCalledOnce();
    await tab(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "ホームへ" }));
  });
});

/*
 * Static guard for the 44px minimum (WCAG 2.5.8 / plan §8.2): happy-dom has no layout, so axe's
 * `target-size` always passes here. Every link and button must carry the `tap-target` utility;
 * sizes themselves are measured in the browser run (docs/accessibility.md).
 */
describe("tap targets", () => {
  it.each([
    ["landing", <LandingPage key="l" onStart={noop} />],
    ["terms", <LegalPage key="t" document={TERMS} />],
    ["contact", <LegalPage key="c" document={CONTACT_PAGE} />],
    ["waiting (error)", waiting({ status: "error", kind: "busy" })],
    ["chat", chat()],
    ["ended", ended("partner_left")],
    ["error", <ErrorPage key="e" kind="busy" onRetry={noop} onHome={noop} />],
    ["passport", <PassportPage key="p" />],
    ["passport settings", <PassportSettingsPage key="ps" siteKey={null} />],
  ] as const)("%s: every link and button has the tap-target utility", (_name, ui) => {
    render(ui);
    const controls = [...document.querySelectorAll<HTMLElement>("a, button")];
    expect(controls.length).toBeGreaterThan(0);
    const small = controls.filter((el) => !el.classList.contains("tap-target"));
    expect(small.map((el) => el.outerHTML.slice(0, 120))).toEqual([]);
  });
});

describe("live regions", () => {
  it.each([
    // One per searchable combobox (UI-09): the number of matches once typing settles; and the share sheet's
    // result (SHARE-01, inside its closed dialog until opened).
    ["landing", <LandingPage key="l" onStart={noop} />, 3],
    ["waiting", waiting({ status: "waiting", cancelling: false }), 1],
    // Composer error + new-message announcer + safety notice + new POP Passport stamp (PASS-04).
    ["chat", chat(), 4],
    // Requeue announcement + safety progress.
    ["ended", ended("left"), 2],
    ["error", <ErrorPage key="e" kind="busy" onRetry={noop} onHome={noop} />, 1],
  ] as const)("%s has a small, fixed set of polite regions", (_name, ui, count) => {
    render(ui);
    const regions = document.querySelectorAll('[role="status"], [aria-live="polite"]');
    expect(regions).toHaveLength(count);
    // Nothing is assertive except explicit alerts.
    expect(document.querySelectorAll('[aria-live="assertive"]')).toHaveLength(0);
  });
});
