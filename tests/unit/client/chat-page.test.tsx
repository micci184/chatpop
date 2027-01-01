import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatServerEvent } from "../../../src/client/features/chat/chatState";
import { CHAT_SAFETY_NOTE } from "../../../src/client/features/chat/MessageList";
import {
  type ChatController,
  useChatController,
} from "../../../src/client/features/chat/useChatController";
import {
  BLOCK_COPY,
  REPORT_COPY,
  REPORT_REASON_LABELS,
  SAFETY_STATUS_COPY,
} from "../../../src/client/features/safety/copy";
import type { SafetyActionStatus } from "../../../src/client/features/safety/status";
import { LocaleProvider } from "../../../src/client/i18n/locale";
import { ChatPage, type ChatPageProps } from "../../../src/client/pages/ChatPage";
import { LIMITS } from "../../../src/config/limits";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import type { Profile } from "../../../src/shared/schemas";
import type { ClientEvent } from "../../../src/shared/types";

const MATCH = "0b7c1f3e-2a4d-4c6e-8f10-123456789abc";
const OTHER_MATCH = "1b7c1f3e-2a4d-4c6e-8f10-123456789abc";

let controller: ChatController;
let sendSpy: ReturnType<typeof vi.fn<(event: ClientEvent) => void>>;
const onBlock = vi.fn();
const onReport = vi.fn();

let idCounter = 0;

function Harness() {
  controller = useChatController({
    matchId: MATCH,
    send: sendSpy,
    createId: () => `m${idCounter++}`,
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
      onBlock={onBlock}
      onReport={onReport}
    />
  );
}

function setup() {
  render(<Harness />);
  return screen.getByRole("textbox", { name: "メッセージ" }) as HTMLTextAreaElement;
}

function receive(event: ChatServerEvent) {
  act(() => controller.receive(event));
}

function partnerSays(text: string) {
  receive({ v: PROTOCOL_VERSION, type: "chat.message", matchId: MATCH, text, sentAt: 1 });
}

const sends = () =>
  sendSpy.mock.calls.map(([e]) => e).filter((e) => e.type === "chat.send") as Extract<
    ClientEvent,
    { type: "chat.send" }
  >[];
const typings = () =>
  sendSpy.mock.calls
    .map(([e]) => e)
    .filter((e) => e.type === "chat.typing")
    .map((e) => (e as Extract<ClientEvent, { type: "chat.typing" }>).typing);

beforeEach(() => {
  sendSpy = vi.fn<(event: ClientEvent) => void>();
  onBlock.mockReset();
  onReport.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ChatPage: usage rules", () => {
  it("shows the safety note at the top of the conversation, before and after messages", () => {
    setup();
    const log = screen.getByRole("region", { name: "会話" });
    expect(log.firstElementChild?.textContent).toBe(CHAT_SAFETY_NOTE);
    act(() => partnerSays("こんにちは"));
    expect(log.firstElementChild?.textContent).toBe(CHAT_SAFETY_NOTE);
  });
});

describe("ChatPage: partner profile", () => {
  it("shows the partner's nickname as the heading and what they shared, as plain text", () => {
    render(
      <ChatPage
        partner={{ nickname: "<b>そら</b>", ageGroup: "20s", region: "JP" }}
        messages={[]}
        partnerTyping={false}
        onSend={() => {}}
        onRetry={() => {}}
        onTyping={() => {}}
        onLeave={() => {}}
        onNext={() => {}}
        onBlock={() => {}}
        onReport={() => {}}
      />,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("<b>そら</b>");
    expect(heading.querySelector("b")).toBeNull();
    // Age group, then the flag named by the country, then the place (the country without a subdivision).
    const line = heading.nextElementSibling as HTMLElement;
    expect(line.textContent).toBe("20代·日本");
    const flag = screen.getByRole("img", { name: "日本" });
    // From this site's own files (the build check covers "never a data: URL", see the build test).
    expect(flag.getAttribute("src")).toBeTruthy();
    // The "Chatting" status line is gone (UI-08).
    expect(screen.queryByText(/チャット中/)).toBeNull();
  });

  it("adds the partner's subdivision in the viewer's language once its names load", async () => {
    render(
      <ChatPage
        partner={{ ageGroup: "30s", region: "JP", subdivision: "JP-47" }}
        messages={[]}
        partnerTyping={false}
        onSend={() => {}}
        onRetry={() => {}}
        onTyping={() => {}}
        onLeave={() => {}}
        onNext={() => {}}
        onBlock={() => {}}
        onReport={() => {}}
      />,
    );
    // The country name until the subdivision names load, then the subdivision next to the flag.
    expect(screen.getByText("日本")).toBeTruthy();
    expect(await screen.findByText("沖縄県")).toBeTruthy();
    expect(screen.getByRole("img", { name: "日本" })).toBeTruthy();
  });

  it("falls back to an anonymous heading when nothing was shared", () => {
    setup();
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("匿名の相手");
    expect(heading.nextElementSibling).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  function renderPartner(partner: Profile, extra: Partial<ChatPageProps> = {}) {
    return render(
      <ChatPage
        partner={partner}
        messages={[]}
        partnerTyping={false}
        onSend={() => {}}
        onRetry={() => {}}
        onTyping={() => {}}
        onLeave={() => {}}
        onNext={() => {}}
        onBlock={() => {}}
        onReport={() => {}}
        {...extra}
      />,
    );
  }

  it('shows "Other" without a flag, and a country alone without the age group', () => {
    const { unmount } = renderPartner({ region: "other" });
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.nextElementSibling?.textContent).toBe("その他");
    expect(screen.queryByRole("img")).toBeNull();
    unmount();
    renderPartner({ region: "BR" });
    expect(screen.getByRole("img", { name: "ブラジル" })).toBeTruthy();
    expect(screen.queryByText("·")).toBeNull();
  });

  it("names the flag in the display language", () => {
    render(
      <LocaleProvider initial="en">
        <ChatPage
          partner={{ ageGroup: "50plus", region: "GB" }}
          messages={[]}
          partnerTyping={false}
          onSend={() => {}}
          onRetry={() => {}}
          onTyping={() => {}}
          onLeave={() => {}}
          onNext={() => {}}
          onBlock={() => {}}
          onReport={() => {}}
        />
      </LocaleProvider>,
    );
    expect(screen.getByRole("img", { name: "United Kingdom" })).toBeTruthy();
    expect(screen.getByText("50+")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next: find a new partner" })).toBeTruthy();
  });

  it("truncates a long nickname and place without pushing Next or the menu away", () => {
    renderPartner({
      nickname: "とても長いニックネームとても長いニックネーム",
      ageGroup: "20s",
      region: "GB",
    });
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("truncate");
    expect(screen.getByText("イギリス").className).toContain("truncate");
    expect(screen.getByRole("button", { name: "次の相手をさがす" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "メニュー" })).toBeTruthy();
  });
});

describe("ChatPage: Next (UI-08)", () => {
  it("calls onNext on one tap, with no confirmation", async () => {
    const onNext = vi.fn();
    render(
      <ChatPage
        messages={[]}
        partnerTyping={false}
        onSend={() => {}}
        onRetry={() => {}}
        onTyping={() => {}}
        onLeave={() => {}}
        onNext={onNext}
        onBlock={() => {}}
        onReport={() => {}}
      />,
    );
    const next = screen.getByRole("button", { name: "次の相手をさがす" });
    await userEvent.click(next);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it('is disabled once "end chat" was confirmed, so a second leave is never sent', async () => {
    const onNext = vi.fn();
    const onLeave = vi.fn();
    render(
      <ChatPage
        messages={[]}
        partnerTyping={false}
        onSend={() => {}}
        onRetry={() => {}}
        onTyping={() => {}}
        onLeave={onLeave}
        onNext={onNext}
        onBlock={() => {}}
        onReport={() => {}}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "メニュー" }));
    await userEvent.click(screen.getByRole("button", { name: "会話を終了する" }));
    await userEvent.click(screen.getByRole("button", { name: "あいさつせずに終了" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
    const next = screen.getByRole("button", { name: "次の相手をさがす" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    await userEvent.click(next);
    expect(onNext).not.toHaveBeenCalled();
  });
});

describe("ChatPage: sending", () => {
  it("sends on Enter, shows sending, then sent on chat.ack (worded as sent, not read)", async () => {
    const input = setup();
    await userEvent.type(input, "こんにちは{Enter}");

    expect(sends()).toHaveLength(1);
    const [event] = sends();
    expect(event).toMatchObject({
      v: PROTOCOL_VERSION,
      type: "chat.send",
      matchId: MATCH,
      text: "こんにちは",
    });
    expect(input.value).toBe("");
    expect(screen.getByText("送信中…")).toBeTruthy();

    receive({
      v: PROTOCOL_VERSION,
      type: "chat.ack",
      matchId: MATCH,
      clientMsgId: event?.clientMsgId ?? "",
      sentAt: 5,
    });
    expect(screen.queryByText("送信中…")).toBeNull();
    expect(screen.getByText("送信済み")).toBeTruthy();
    expect(screen.queryByText(/既読|届きました/)).toBeNull();
  });

  it("inserts a line break on Shift+Enter instead of sending", async () => {
    const input = setup();
    await userEvent.type(input, "一行目{Shift>}{Enter}{/Shift}二行目");
    expect(sends()).toHaveLength(0);
    expect(input.value).toBe("一行目\n二行目");
    await userEvent.click(screen.getByRole("button", { name: "送信" }));
    expect(sends()[0]?.text).toBe("一行目\n二行目");
  });

  it("never sends on the Enter that confirms an IME composition", () => {
    const input = setup();
    fireEvent.change(input, { target: { value: "にほんご" } });

    // Chrome / Firefox: keydown during composition has isComposing = true.
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    // Even without isComposing, an open composition session blocks sending.
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.compositionEnd(input);
    // Safari: the confirming keydown arrives after compositionend with keyCode 229.
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(sends()).toHaveLength(0);

    // A real Enter afterwards sends.
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sends()).toHaveLength(1);
  });

  it("keeps focus in the textarea when the send button is pressed, without typing: false first", () => {
    vi.useFakeTimers();
    const input = setup();
    input.focus();
    fireEvent.change(input, { target: { value: "hi" } });
    act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs));
    const button = screen.getByRole("button", { name: "送信" });
    // The default action of pointerdown (moving focus) is cancelled.
    expect(fireEvent.pointerDown(button)).toBe(false);
    fireEvent.click(button);
    expect(sendSpy.mock.calls.map(([e]) => e.type)).toEqual(["chat.typing", "chat.send"]);
    expect(document.activeElement).toBe(input);
  });

  it("does not send a blank draft", async () => {
    const input = setup();
    await userEvent.type(input, "   {Enter}");
    expect(sends()).toHaveLength(0);
    expect((screen.getByRole("button", { name: "送信" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ChatPage: validation", () => {
  it("shows inline errors from the shared text rules and blocks sending", () => {
    const input = setup();
    // The live region exists before any error, so its first message is announced.
    const errorRegion = document.getElementById(`${input.id}-error`) as HTMLElement | null;
    expect(errorRegion?.getAttribute("aria-live")).toBe("polite");
    expect(errorRegion?.textContent).toBe("");
    const send = screen.getByRole("button", { name: "送信" }) as HTMLButtonElement;

    fireEvent.change(input, { target: { value: "あ".repeat(LIMITS.messageMaxCodePoints + 1) } });
    expect(
      screen.getByText(`${LIMITS.messageMaxCodePoints}文字以内で入力してください。`),
    ).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(send.disabled).toBe(true);
    expect(
      screen.getByText(`${LIMITS.messageMaxCodePoints + 1}/${LIMITS.messageMaxCodePoints}`),
    ).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });

    fireEvent.change(input, {
      target: { value: `${"x\n".repeat(LIMITS.messageMaxLineBreaks + 1)}x` },
    });
    expect(screen.getByText(`改行は${LIMITS.messageMaxLineBreaks}回までです。`)).toBeTruthy();

    fireEvent.change(input, { target: { value: "abc\u202Eevil" } });
    expect(screen.getByText(/送信できない文字/)).toBeTruthy();

    fireEvent.change(input, { target: { value: "\u200B" } });
    expect(screen.getByText("表示される文字を入力してください。")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });

    expect(sends()).toHaveLength(0);
  });
});

describe("ChatPage: rendering safety", () => {
  const XSS =
    '<img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">x</a>';

  it("renders partner and own text inertly as plain text", async () => {
    const input = setup();
    partnerSays(XSS);
    fireEvent.change(input, { target: { value: XSS } });
    fireEvent.keyDown(input, { key: "Enter" });

    const log = screen.getByRole("region", { name: "会話" });
    expect(log.querySelector("img, script, a")).toBeNull();
    expect(within(log).getAllByText(XSS)).toHaveLength(2);
  });

  it("isolates message direction and wraps long words and URLs", () => {
    setup();
    const url = `https://example.com/${"a".repeat(300)}`;
    partnerSays(url);
    const text = screen.getByText(url);
    expect(text.getAttribute("dir")).toBe("auto");
    expect(text.className).toContain("[unicode-bidi:plaintext]");
    expect(text.closest("p")?.className).toContain("[overflow-wrap:anywhere]");
    // Not auto-linked (protocol §3: no auto-linking in MVP).
    expect(text.closest("a")).toBeNull();
  });
});

describe("ChatPage: failures", () => {
  function sendOne(input: HTMLTextAreaElement, text = "hello") {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: "Enter" });
    const last = sends().at(-1);
    if (!last) throw new Error("not sent");
    return last.clientMsgId;
  }

  it("enables retry for a rate-limited message only after retryAfterMs", () => {
    vi.useFakeTimers();
    const input = setup();
    const id = sendOne(input);
    receive({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "rate_limited",
      fatal: false,
      rejected: "chat.send",
      clientMsgId: id,
      retryAfterMs: 3_000,
    });

    expect(screen.getByText(/送信が続いたため送れませんでした/)).toBeTruthy();
    const retry = screen.getByRole("button", { name: "再送信" }) as HTMLButtonElement;
    expect(retry.disabled).toBe(true);

    act(() => vi.advanceTimersByTime(3_000));
    expect(retry.disabled).toBe(false);
    fireEvent.click(retry);

    expect(sends()).toHaveLength(2);
    expect(sends()[1]?.text).toBe("hello");
    // Same correlation id, so the server could recognize a duplicate.
    expect(sends()[1]?.clientMsgId).toBe(id);
    expect(screen.getByText("送信中…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "再送信" })).toBeNull();
  });

  it("offers retry after a generic error but not after the chat ended", () => {
    const input = setup();
    const first = sendOne(input, "one");
    receive({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "internal_error",
      fatal: false,
      clientMsgId: first,
    });
    expect(screen.getByText("送信できませんでした。")).toBeTruthy();
    expect((screen.getByRole("button", { name: "再送信" }) as HTMLButtonElement).disabled).toBe(
      false,
    );

    cleanup();
    const input2 = setup();
    const second = sendOne(input2, "two");
    receive({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "stale_match",
      fatal: false,
      clientMsgId: second,
    });
    expect(screen.getByText("会話が終了したため送信できませんでした。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "再送信" })).toBeNull();
  });

  it("shows a lost connection as a failure without retry", () => {
    const input = setup();
    sendOne(input);
    act(() => controller.disconnected());
    expect(screen.getByText("接続が切れたため送信できませんでした。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "再送信" })).toBeNull();
    expect(sends()).toHaveLength(1);
  });

  it("announces a failed send in the live region", () => {
    const input = setup();
    const id = sendOne(input);
    receive({
      v: PROTOCOL_VERSION,
      type: "error",
      code: "internal_error",
      fatal: false,
      clientMsgId: id,
    });
    const live = document.querySelector('[aria-live="polite"][aria-atomic="true"]');
    expect(live?.textContent).toBe("メッセージを送信できませんでした。");
  });
});

describe("ChatPage: typing", () => {
  it("shows the partner typing indicator until it expires", () => {
    vi.useFakeTimers();
    setup();
    receive({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: true });
    expect(screen.getByText("相手が入力中…")).toBeTruthy();

    act(() => vi.advanceTimersByTime(LIMITS.typingTtlMs - 1_000));
    // A refresh restarts the TTL.
    receive({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: true });
    act(() => vi.advanceTimersByTime(LIMITS.typingTtlMs - 1));
    expect(screen.getByText("相手が入力中…")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("相手が入力中…")).toBeNull();
  });

  it("emits own typing at most once per typingMinIntervalMs, ending with the last state", () => {
    vi.useFakeTimers();
    const input = setup();
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.change(input, { target: { value: "abc" } });
    expect(typings()).toEqual([true]);

    act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs / 2));
    fireEvent.change(input, { target: { value: "" } });
    expect(typings()).toEqual([true]);

    act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs / 2));
    expect(typings()).toEqual([true, false]);

    // Nothing more goes out while idle.
    act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs * 3));
    expect(typings()).toEqual([true, false]);
  });
});

describe("ChatPage: typing and the end of the chat", () => {
  it("hides the partner typing indicator on chat.ended", () => {
    setup();
    receive({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: true });
    expect(screen.getByText("相手が入力中…")).toBeTruthy();
    receive({ v: PROTOCOL_VERSION, type: "chat.ended", matchId: MATCH, reason: "partner_left" });
    expect(screen.queryByText("相手が入力中…")).toBeNull();
  });

  it("ignores typing for another match", () => {
    setup();
    receive({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: OTHER_MATCH, typing: true });
    expect(screen.queryByText("相手が入力中…")).toBeNull();
  });

  it("cancels a pending trailing typing report and sends none after chat.ended", () => {
    vi.useFakeTimers();
    const input = setup();
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.change(input, { target: { value: "" } });
    expect(typings()).toEqual([true]);

    receive({ v: PROTOCOL_VERSION, type: "chat.ended", matchId: MATCH, reason: "partner_left" });
    act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs * 2));
    fireEvent.change(input, { target: { value: "after" } });
    act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs * 2));
    expect(typings()).toEqual([true]);
  });

  it("sends no typing report after the connection dropped", () => {
    vi.useFakeTimers();
    const input = setup();
    act(() => controller.disconnected());
    fireEvent.change(input, { target: { value: "a" } });
    act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs * 2));
    expect(typings()).toEqual([]);
  });

  it("never announces typing: the indicator is outside every live region and the announcer stays quiet", () => {
    vi.useFakeTimers();
    setup();
    const live = () => document.querySelector('[aria-live="polite"][aria-atomic="true"]');
    for (let i = 0; i < 5; i++) {
      receive({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: i % 2 === 0 });
      act(() => vi.advanceTimersByTime(LIMITS.typingMinIntervalMs));
    }
    receive({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH, typing: true });
    const indicator = screen.getByText("相手が入力中…");
    expect(indicator.closest("[aria-live], [role=status], [role=alert], [role=log]")).toBeNull();
    expect(live()?.textContent).toBe("");
    // Expiry is silent too.
    act(() => vi.advanceTimersByTime(LIMITS.typingTtlMs));
    expect(screen.queryByText("相手が入力中…")).toBeNull();
    expect(live()?.textContent).toBe("");
  });
});

describe("ChatPage: scrolling and announcements", () => {
  function mockScroller() {
    const log = screen.getByRole("region", { name: "会話" });
    let top = 0;
    Object.defineProperty(log, "scrollHeight", { configurable: true, get: () => 1_000 });
    Object.defineProperty(log, "clientHeight", { configurable: true, get: () => 300 });
    Object.defineProperty(log, "scrollTop", {
      configurable: true,
      get: () => top,
      set: (v: number) => {
        top = Math.min(v, 700);
      },
    });
    Object.defineProperty(log, "scrollTo", {
      configurable: true,
      value: ({ top: v }: { top: number }) => {
        top = Math.min(v, 700);
      },
    });
    return {
      log,
      get top() {
        return top;
      },
      set top(v: number) {
        top = v;
      },
    };
  }

  it("follows new messages while at the bottom", () => {
    setup();
    const scroller = mockScroller();
    scroller.top = 700;
    fireEvent.scroll(scroller.log);
    partnerSays("hello");
    expect(scroller.top).toBe(700);
    expect(screen.queryByRole("button", { name: /新しいメッセージ/ })).toBeNull();
  });

  it("keeps the position while reading history and offers a jump to new messages", () => {
    const input = setup();
    const scroller = mockScroller();
    scroller.top = 100;
    fireEvent.scroll(scroller.log);

    partnerSays("one");
    partnerSays("two");
    expect(scroller.top).toBe(100);
    const jump = screen.getByRole("button", { name: "新しいメッセージ 2件" });

    fireEvent.click(jump);
    expect(scroller.top).toBe(700);
    expect(screen.queryByRole("button", { name: /新しいメッセージ/ })).toBeNull();

    // Sending your own message always scrolls down.
    scroller.top = 0;
    fireEvent.scroll(scroller.log);
    fireEvent.change(input, { target: { value: "mine" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(scroller.top).toBe(700);
  });

  it("ignores intermediate scroll events of the smooth jump to new messages", () => {
    setup();
    const scroller = mockScroller();
    // A smooth scroll that only starts moving (the browser animates the rest).
    Object.defineProperty(scroller.log, "scrollTo", { configurable: true, value: () => {} });
    scroller.top = 0;
    fireEvent.scroll(scroller.log);
    partnerSays("one");
    fireEvent.click(screen.getByRole("button", { name: "新しいメッセージ 1件" }));

    scroller.top = 300;
    fireEvent.scroll(scroller.log);
    // Still treated as following: a new message does not bring the jump button back.
    partnerSays("two");
    expect(screen.queryByRole("button", { name: /新しいメッセージ/ })).toBeNull();

    // Once the scroll has ended, scrolling up is the user's again.
    fireEvent(scroller.log, new Event("scrollend"));
    scroller.top = 0;
    fireEvent.scroll(scroller.log);
    partnerSays("three");
    expect(screen.getByRole("button", { name: "新しいメッセージ 1件" })).toBeTruthy();
  });

  it("announces partner messages but not own sends", () => {
    const input = setup();
    const live = () => document.querySelector('[aria-live="polite"][aria-atomic="true"]');
    fireEvent.change(input, { target: { value: "mine" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(live()?.textContent).toBe("");

    partnerSays("やあ");
    expect(live()?.textContent).toBe("相手: やあ");
    partnerSays("やあ");
    expect(live()?.textContent).toBe("相手: やあ");
  });
});

describe("ChatPage: end menu", () => {
  it("confirms before leaving", async () => {
    setup();
    const user = userEvent.setup();
    const menu = screen.getByRole("button", { name: "メニュー" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");

    await user.click(menu);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Escape}");
    expect(menu.getAttribute("aria-expanded")).toBe("false");

    await user.click(menu);
    await user.click(screen.getByRole("button", { name: "会話を終了する" }));
    expect(sendSpy).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "あいさつせずに終了" }));
    expect(sendSpy).toHaveBeenCalledWith({
      v: PROTOCOL_VERSION,
      type: "chat.leave",
      matchId: MATCH,
    });
  });

  // FAREWELL-01: three choices; focus starts on staying; the goodbye goes before the leave.
  it("starts the end dialog on 'keep chatting', which sends nothing", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("button", { name: "会話を終了する" }));
    const dialog = screen.getByRole("dialog", { name: "会話を終了しますか？" });
    const keep = within(dialog).getByRole("button", { name: "会話を続ける" });
    expect(document.activeElement).toBe(keep);
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["あいさつして終了", "あいさつせずに終了", "会話を続ける"]);
    expect(within(dialog).getByText(/話してくれてありがとう！またね/)).toBeTruthy();
    await user.click(keep);
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("sends the goodbye as an ordinary message, then leaves", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("button", { name: "会話を終了する" }));
    await user.click(screen.getByRole("button", { name: "あいさつして終了" }));
    expect(sendSpy.mock.calls.map(([e]) => e)).toEqual([
      {
        v: PROTOCOL_VERSION,
        type: "chat.send",
        matchId: MATCH,
        clientMsgId: expect.any(String),
        text: "話してくれてありがとう！またね",
      },
      { v: PROTOCOL_VERSION, type: "chat.leave", matchId: MATCH },
    ]);
  });

  it("blocks only after the block dialog is confirmed", async () => {
    setup();
    const user = userEvent.setup();
    const menu = screen.getByRole("button", { name: "メニュー" });
    await user.click(menu);
    await user.click(screen.getByRole("button", { name: "この相手をブロック" }));
    const dialog = screen.getByRole("dialog", { name: BLOCK_COPY.title }) as HTMLDialogElement;
    // The chat is running, so the dialog says that blocking ends it.
    expect(dialog.textContent).toContain(BLOCK_COPY.endsChat);
    await user.click(within(dialog).getByRole("button", { name: BLOCK_COPY.cancel }));
    expect(onBlock).not.toHaveBeenCalled();

    await user.click(menu);
    await user.click(screen.getByRole("button", { name: "この相手をブロック" }));
    await user.click(within(dialog).getByRole("button", { name: BLOCK_COPY.confirm }));
    expect(onBlock).toHaveBeenCalledOnce();
    expect(dialog.open).toBe(false);
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("reports only with a reason chosen in the report dialog", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("button", { name: "通報する" }));
    const dialog = screen.getByRole("dialog", { name: REPORT_COPY.title }) as HTMLDialogElement;
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.submit }));
    expect(onReport).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("radio", { name: REPORT_REASON_LABELS.spam }));
    await user.click(within(dialog).getByRole("button", { name: REPORT_COPY.submit }));
    expect(onReport).toHaveBeenCalledExactlyOnceWith("spam");
    expect(dialog.open).toBe(false);
    expect(sendSpy).not.toHaveBeenCalled();
  });
});

describe("ChatPage: report / block progress", () => {
  function renderStatic(status: { report?: SafetyActionStatus; block?: SafetyActionStatus }) {
    const props = {
      messages: [],
      partnerTyping: false,
      onSend: vi.fn(),
      onRetry: vi.fn(),
      onTyping: vi.fn(),
      onLeave: vi.fn(),
      onNext: vi.fn(),
      onBlock,
      onReport,
    };
    const view = render(
      <ChatPage {...props} reportStatus={status.report} blockStatus={status.block} />,
    );
    return (next: { report?: SafetyActionStatus; block?: SafetyActionStatus }) =>
      view.rerender(<ChatPage {...props} reportStatus={next.report} blockStatus={next.block} />);
  }

  it("shows and announces progress, and allows one report per match", async () => {
    const user = userEvent.setup();
    const rerender = renderStatic({});
    const menu = screen.getByRole("button", { name: "メニュー" });

    rerender({ report: "sending" });
    expect(
      screen
        .getAllByRole("status")
        .some((el) => el.textContent === SAFETY_STATUS_COPY.reportSending),
    ).toBe(true);
    await user.click(menu);
    const sendingItem = screen.getByRole("button", { name: "通報を送信中…" });
    expect(sendingItem.getAttribute("aria-disabled")).toBe("true");
    await user.click(sendingItem);
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender({ report: "done" });
    expect(
      screen.getAllByRole("status").some((el) => el.textContent === SAFETY_STATUS_COPY.reportDone),
    ).toBe(true);
    const doneItem = screen.getByRole("button", { name: "通報済み" });
    expect(doneItem.getAttribute("aria-disabled")).toBe("true");
    await user.click(doneItem);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onReport).not.toHaveBeenCalled();
  });

  it("lets a failed report be tried again", async () => {
    const user = userEvent.setup();
    renderStatic({ report: "failed" });
    expect(
      screen
        .getAllByRole("status")
        .some((el) => el.textContent === SAFETY_STATUS_COPY.reportFailed),
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("button", { name: "通報する" }));
    expect(screen.getByRole("dialog", { name: REPORT_COPY.title })).toBeTruthy();
  });

  it("disables the block entry while a block is being sent", async () => {
    const user = userEvent.setup();
    renderStatic({ block: "sending" });
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    const item = screen.getByRole("button", { name: "ブロック中…" });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    await user.click(item);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onBlock).not.toHaveBeenCalled();
  });
});
