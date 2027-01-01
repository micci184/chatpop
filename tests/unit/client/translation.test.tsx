import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatController,
  useChatController,
} from "../../../src/client/features/chat/useChatController";
import { TRANSLATION_COPY } from "../../../src/client/features/translation/copy";
import { detectLanguage } from "../../../src/client/features/translation/detect";
import {
  parseTranslationSettings,
  readTranslationSettings,
  resetTranslationSettingsForTests,
  setTranslationSettings,
  TRANSLATION_STORAGE_KEY,
} from "../../../src/client/features/translation/settings";
import { TranslationSettings } from "../../../src/client/features/translation/TranslationSettings";
import {
  resetTranslatorForTests,
  type TranslationEnvironment,
  translateMessage,
} from "../../../src/client/features/translation/translator";
import { LOCALES, type Locale, LocaleProvider } from "../../../src/client/i18n/locale";
import { ChatPage } from "../../../src/client/pages/ChatPage";
import { TRANSLATION } from "../../../src/config/translation";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import type { Profile } from "../../../src/shared/schemas";
import type { ClientEvent } from "../../../src/shared/types";
import { expectNoAxeViolations } from "./axe";

// TRANS-02: translating received messages on the reader's side, with both people's consent.

const MATCH = "0b7c1f3e-2a4d-4c6e-8f10-123456789abc";
const JA = TRANSLATION_COPY.ja;

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetTranslationSettingsForTests();
  resetTranslatorForTests();
  vi.restoreAllMocks();
});

/** A translation environment that never leaves the test: `server` stands in for POST /api/translate. */
function fakeEnvironment(overrides: Partial<TranslationEnvironment> = {}) {
  const server = vi.fn(
    async (text: string, _source: Locale, target: Locale) => `[${target}] ${text}`,
  );
  const onDevice = vi.fn(async () => null as string | null);
  const env: TranslationEnvironment = {
    detect: async () => null,
    onDevice,
    server,
    now: () => Date.now(),
    ...overrides,
  };
  return { env, server, onDevice };
}

describe("detectLanguage", () => {
  it.each([
    ["こんにちは、元気？", "ja"],
    ["今日は暑いですね", "ja"],
    ["안녕하세요 반가워요", "ko"],
    ["สวัสดีครับ", "th"],
    ["你们在说什么", "zh-Hans"],
    ["你們在說什麼", "zh-Hant"],
    ["Hello, how are you doing?", "en"],
    ["Hola, ¿cómo estás?", "es"],
    ["Bonjour, je suis très content", "fr"],
  ] as const)("finds %j to be %s", (text, locale) => {
    expect(detectLanguage(text)).toBe(locale);
  });

  it.each(["ok", "😀👍", "123", "!!", "lol", "好"])("is not sure about %j", (text) => {
    expect(detectLanguage(text)).toBeNull();
  });
});

describe("translation settings", () => {
  it("are off unless a valid record says otherwise", () => {
    for (const raw of [null, "", "{", "[]", '{"v":2,"allow":true}', '{"v":1,"allow":"yes"}']) {
      expect(parseTranslationSettings(raw)).toEqual({ allow: false, receive: false });
    }
    expect(parseTranslationSettings('{"v":1,"allow":true,"receive":false}')).toEqual({
      allow: true,
      receive: false,
    });
  });

  it("are kept on this device only", () => {
    setTranslationSettings({ receive: true });
    expect(JSON.parse(localStorage.getItem(TRANSLATION_STORAGE_KEY) ?? "")).toEqual({
      v: 1,
      allow: false,
      receive: true,
    });
    resetTranslationSettingsForTests();
    expect(readTranslationSettings()).toEqual({ allow: false, receive: true });
  });
});

describe("translateMessage", () => {
  it("leaves a message in the reader's language or of unclear language alone", async () => {
    const { env, server, onDevice } = fakeEnvironment();
    expect(await translateMessage("こんにちは", "ja", env)).toEqual({ kind: "skipped" });
    expect(await translateMessage("ok", "ja", env)).toEqual({ kind: "skipped" });
    expect(server).not.toHaveBeenCalled();
    expect(onDevice).not.toHaveBeenCalled();
  });

  it("leaves the other Chinese script to the device, never the server", async () => {
    const { env, server } = fakeEnvironment();
    expect(await translateMessage("你們在說什麼", "zh-Hans", env)).toEqual({ kind: "skipped" });
    expect(server).not.toHaveBeenCalled();
  });

  it("prefers the device's own translator and only then asks the server", async () => {
    const onDevice = vi.fn(async () => "デバイス訳");
    const { env, server } = fakeEnvironment({ onDevice });
    expect(await translateMessage("Hello there, how are you?", "ja", env)).toEqual({
      kind: "translated",
      text: "デバイス訳",
    });
    expect(onDevice).toHaveBeenCalledWith("Hello there, how are you?", "en", "ja");
    expect(server).not.toHaveBeenCalled();
  });

  it("trusts the device's language detector over the built-in guess", async () => {
    const { env, server } = fakeEnvironment({ detect: async () => "fr" });
    await translateMessage("Hello there", "ja", env);
    expect(server).toHaveBeenCalledWith("Hello there", "fr", "ja");
  });

  it("falls back to the server, then waits before asking it again after a failure", async () => {
    let now = 1_000;
    const server = vi.fn(async () => {
      throw new Error("503");
    });
    const { env } = fakeEnvironment({ server, now: () => now });
    expect(await translateMessage("Hello there", "ja", env)).toEqual({ kind: "failed" });
    expect(await translateMessage("Hello again", "ja", env)).toEqual({ kind: "failed" });
    expect(server).toHaveBeenCalledTimes(1);
    now += TRANSLATION.clientBackoffMs;
    server.mockResolvedValueOnce("やあ" as never);
    expect(await translateMessage("Hello again", "ja", env)).toEqual({
      kind: "translated",
      text: "やあ",
    });
  });
});

/* ----- In the chat ----- */

let controller: ChatController;

function Harness({ partner, env }: { partner: Profile | undefined; env: TranslationEnvironment }) {
  controller = useChatController({
    matchId: MATCH,
    send: vi.fn<(event: ClientEvent) => void>(),
    createId: () => "m",
  });
  return (
    <ChatPage
      messages={controller.state.messages}
      partnerTyping={controller.state.partnerTyping}
      onSend={controller.sendMessage}
      onRetry={controller.retry}
      onTyping={controller.setTyping}
      onLeave={controller.leave}
      onNext={() => {}}
      onBlock={() => {}}
      onReport={() => {}}
      partner={partner}
      translationEnvironment={env}
    />
  );
}

function renderChat(
  partner: Profile | undefined,
  env: TranslationEnvironment,
  locale: Locale = "ja",
) {
  return render(
    <LocaleProvider initial={locale}>
      <Harness partner={partner} env={env} />
    </LocaleProvider>,
  );
}

function partnerSays(text: string) {
  act(() =>
    controller.receive({
      v: PROTOCOL_VERSION,
      type: "chat.message",
      matchId: MATCH,
      text,
      sentAt: 1,
    }),
  );
}

/** The conversation's message list. */
const log = () => document.querySelector("section ol") as HTMLElement;

describe("translated messages in the chat", () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
  ])("translates nothing unless both agreed (reader %s, partner %s)", async (receive, allow) => {
    setTranslationSettings({ receive });
    const { env, server } = fakeEnvironment();
    renderChat(allow ? { allowTranslation: true } : {}, env);
    partnerSays("Hello, how are you?");
    await act(async () => {});
    expect(server).not.toHaveBeenCalled();
    expect(within(log()).getByText("Hello, how are you?")).toBeTruthy();
    expect(within(log()).queryByText(JA.marker)).toBeNull();
  });

  it("shows the translation as plain text, says it is machine-made, and toggles the original", async () => {
    setTranslationSettings({ receive: true });
    const server = vi.fn(async () => "<b>やあ</b>、元気？");
    const { env } = fakeEnvironment({ server });
    renderChat({ allowTranslation: true }, env);
    partnerSays("Hello, how are you?");
    await waitFor(() => expect(within(log()).getByText("<b>やあ</b>、元気？")).toBeTruthy());
    expect(server).toHaveBeenCalledWith("Hello, how are you?", "en", "ja");
    expect(document.querySelector("b")).toBeNull();
    expect(within(log()).getByText(JA.marker)).toBeTruthy();
    const toggle = within(log()).getByRole("button", { name: JA.showOriginal });
    fireEvent.click(toggle);
    // The same button, now offering the translation back; focus stays on it.
    expect(toggle.textContent).toBe(JA.showTranslation);
    expect(within(log()).getByText("Hello, how are you?")).toBeTruthy();
    expect(within(log()).getByText(JA.originalMarker)).toBeTruthy();
    fireEvent.click(toggle);
    expect(within(log()).getByText("<b>やあ</b>、元気？")).toBeTruthy();
    // Still one row for the one message.
    expect(within(log()).getAllByRole("listitem").length).toBe(1);
  });

  it("leaves messages already in the reader's language alone, with no note", async () => {
    setTranslationSettings({ receive: true });
    const { env, server } = fakeEnvironment();
    renderChat({ allowTranslation: true }, env);
    partnerSays("こんにちは！");
    partnerSays("ok");
    await act(async () => {});
    expect(server).not.toHaveBeenCalled();
    expect(within(log()).queryByText(JA.translating)).toBeNull();
    expect(within(log()).queryByText(JA.marker)).toBeNull();
  });

  it("keeps the conversation in order while a translation is slow, and keeps the original when one fails", async () => {
    setTranslationSettings({ receive: true });
    let release: (value: string) => void = () => {};
    const server = vi
      .fn<TranslationEnvironment["server"]>()
      .mockImplementationOnce(() => new Promise<string>((resolve) => (release = resolve)))
      .mockRejectedValueOnce(new Error("503"));
    const { env } = fakeEnvironment({ server });
    renderChat({ allowTranslation: true }, env);
    partnerSays("Hello there, first message");
    partnerSays("And this is the second message");
    await waitFor(() => expect(within(log()).getByText(JA.translating)).toBeTruthy());
    const texts = () =>
      within(log())
        .getAllByRole("listitem")
        .map((li) => li.textContent ?? "");
    expect(texts()[0]).toContain("Hello there, first message");
    expect(texts()[1]).toContain("And this is the second message");
    await act(async () => release("一つ目"));
    await waitFor(() => expect(within(log()).getByText(JA.failed)).toBeTruthy());
    expect(texts()[0]).toContain("一つ目");
    expect(texts()[1]).toContain("And this is the second message");
    // The notes are quiet: the log is the only live region and they are part of it, never an alert.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stops showing translations at once when the reader turns it off in the menu", async () => {
    setTranslationSettings({ receive: true });
    const { env } = fakeEnvironment();
    renderChat({ allowTranslation: true }, env);
    partnerSays("Hello, how are you?");
    await waitFor(() => expect(within(log()).getByText(JA.marker)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
    const toggle = screen.getByRole("switch", { name: JA.menuReceive });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    expect(readTranslationSettings().receive).toBe(false);
    expect(within(log()).queryByText(JA.marker)).toBeNull();
    expect(within(log()).getByText("Hello, how are you?")).toBeTruthy();
  });

  it("tells the reader when this partner has not allowed translation", () => {
    setTranslationSettings({ receive: true });
    renderChat({}, fakeEnvironment().env);
    fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
    const toggle = screen.getByRole("switch", { name: JA.menuReceive });
    const hint = document.getElementById(toggle.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(JA.partnerNotAllowed);
  });

  it("passes axe with a translated, a pending and a failed message", async () => {
    setTranslationSettings({ receive: true });
    const server = vi
      .fn<TranslationEnvironment["server"]>()
      .mockResolvedValueOnce("やあ")
      .mockRejectedValueOnce(new Error("503"));
    renderChat({ allowTranslation: true }, fakeEnvironment({ server }).env);
    partnerSays("Hello, how are you?");
    partnerSays("Are you there my friend?");
    await waitFor(() => expect(within(log()).getByText(JA.failed)).toBeTruthy());
    await expectNoAxeViolations();
  });

  it.each(LOCALES)("translates into the reader's display language (%s)", async (locale) => {
    setTranslationSettings({ receive: true });
    const { env, server } = fakeEnvironment();
    const text = locale === "ja" ? "Hello, how are you?" : "こんにちは、元気ですか？";
    renderChat({ allowTranslation: true }, env, locale);
    partnerSays(text);
    const copy = TRANSLATION_COPY[locale];
    await waitFor(() => expect(within(log()).getByText(copy.marker)).toBeTruthy());
    expect(server).toHaveBeenCalledWith(text, locale === "ja" ? "en" : "ja", locale);
    expect(within(log()).getByRole("button", { name: copy.showOriginal })).toBeTruthy();
  });
});

describe("translation settings on the top page", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  });

  it("opens two switches, both off by default, that keep the choice", async () => {
    const user = userEvent.setup();
    document.title = "chatpop";
    render(
      <LocaleProvider initial="ja">
        <TranslationSettings />
      </LocaleProvider>,
    );
    await user.click(screen.getByRole("button", { name: new RegExp(`^${JA.title}`) }));
    const dialog = screen.getByRole("dialog", { name: JA.title });
    const receive = within(dialog).getByRole("switch", { name: JA.receiveLabel });
    const allow = within(dialog).getByRole("switch", { name: JA.allowLabel });
    expect(receive.getAttribute("aria-checked")).toBe("false");
    expect(allow.getAttribute("aria-checked")).toBe("false");
    await user.click(allow);
    expect(allow.getAttribute("aria-checked")).toBe("true");
    expect(readTranslationSettings()).toEqual({ allow: true, receive: false });
    // The hint says what leaves the device and where it goes.
    const hint = document.getElementById(receive.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toContain("Cloudflare");
    await expectNoAxeViolations();
  });

  it("warns readers of Traditional Chinese that the server may answer in Simplified", () => {
    expect(TRANSLATION_COPY["zh-Hant"].receiveHint("繁體中文")).toContain("簡體");
  });
});
