import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REACTION_ANNOUNCE_GAP_MS } from "../../../src/client/features/chat/ChatAnnouncer";
import type { ChatMessage } from "../../../src/client/features/chat/chatState";
import {
  receivedReactionsShown,
  setReceivedReactionsShown,
} from "../../../src/client/features/reactions/preference";
import {
  createReactionStore,
  type ReactionStore,
} from "../../../src/client/features/reactions/store";
import { useReactions } from "../../../src/client/features/reactions/useReactions";
import { LocaleProvider } from "../../../src/client/i18n/locale";
import { ChatPage } from "../../../src/client/pages/ChatPage";
import { PROTOCOL_VERSION as v } from "../../../src/shared/protocol";
import type { ClientEvent, Reaction } from "../../../src/shared/types";
import { expectNoAxeViolations } from "./axe";

// #84: the received-reactions switch in the chat menu (tab-only, never stored) and the coalesced
// screen-reader announcements of the partner's reactions.

const MATCH = "0b7c1f3e-2a4d-4c6e-8f10-123456789abc";
const REACTION_ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let sent: ClientEvent[];
let ids: number;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
  sent = [];
  ids = 0;
  setReceivedReactionsShown(true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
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
  setReceivedReactionsShown(true);
});

function makeStore(showReceived = true): ReactionStore {
  return createReactionStore({
    matchId: MATCH,
    send: (event) => sent.push(event),
    createId: () => `r-${++ids}`,
    showReceived,
    onShowReceivedChange: setReceivedReactionsShown,
  });
}

const partner = (n: number, reaction: Reaction = "heart") =>
  ({
    v,
    type: "chat.reaction",
    matchId: MATCH,
    reactionId: REACTION_ID(n),
    reaction,
    sentAt: 1,
  }) as const;
const reacted = (clientReactionId: string, reaction: Reaction = "good") =>
  ({ v, type: "chat.reacted", matchId: MATCH, clientReactionId, reaction, sentAt: 1 }) as const;

function page(store: ReactionStore, messages: readonly ChatMessage[] = []) {
  return (
    <ChatPage
      messages={messages}
      partnerTyping={false}
      onSend={() => {}}
      onRetry={() => {}}
      onTyping={() => {}}
      onLeave={() => {}}
      onNext={() => {}}
      onBlock={() => {}}
      onReport={() => {}}
      reactions={store}
    />
  );
}

function renderChat(store: ReactionStore, locale: "ja" | "en" = "ja") {
  return render(<LocaleProvider initial={locale}>{page(store)}</LocaleProvider>);
}

/** What the polite live region currently says. */
const spoken = () =>
  document.querySelector('[aria-live="polite"][aria-atomic="true"]')?.textContent ?? "";

const openMenu = (name = "メニュー") => fireEvent.click(screen.getByRole("button", { name }));

describe("received reactions switch", () => {
  it("is a labelled switch in the chat menu, on by default, that keeps the menu open", () => {
    renderChat(makeStore());
    openMenu();
    const toggle = screen.getByRole("switch", { name: "相手のリアクション" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(toggle.textContent).toContain("オン");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    // The state is written out, not shown by color alone, and the menu is still open.
    expect(toggle.textContent).toContain("オフ");
    expect(screen.getByRole("switch", { name: "相手のリアクション" })).toBe(toggle);
    expect(screen.getByRole("button", { name: "メニュー" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("off: received reactions are neither drawn nor announced; the ones on screen go; sending still works", () => {
    const store = makeStore();
    const { container } = renderChat(store);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Goodを送る" }));
      store.receive(reacted("r-1"));
      store.receive(partner(1));
    });
    expect(container.querySelectorAll("[data-reaction]")).toHaveLength(2);
    act(() => store.setShowReceived(false));
    // The partner's animation is gone (and its timer); the own one plays on.
    expect(
      [...container.querySelectorAll("[data-reaction]")].map((n) =>
        n.getAttribute("data-reaction"),
      ),
    ).toEqual(["good"]);

    act(() => vi.advanceTimersByTime(REACTION_ANNOUNCE_GAP_MS * 2));
    const before = spoken();
    act(() => store.receive(partner(2, "pop")));
    act(() => vi.advanceTimersByTime(REACTION_ANNOUNCE_GAP_MS * 2));
    expect(container.querySelector('[data-reaction="pop"]')).toBeNull();
    expect(spoken()).toBe(before);

    fireEvent.click(screen.getByRole("button", { name: "Heartを送る" }));
    expect(sent.at(-1)).toMatchObject({ type: "chat.react", reaction: "heart" });
  });

  it("carries over to the next match of the tab, in memory only", () => {
    const store = makeStore();
    store.setShowReceived(false);
    expect(receivedReactionsShown()).toBe(false);
    const { result } = renderHook(() => useReactions(MATCH, () => {}));
    expect(result.current.getSnapshot().showReceived).toBe(false);
    // Nothing is written to the browser's storage.
    expect(globalThis.localStorage?.length ?? 0).toBe(0);
    expect(globalThis.sessionStorage?.length ?? 0).toBe(0);
  });

  it("is translated", () => {
    renderChat(makeStore(), "en");
    openMenu("Menu");
    const toggle = screen.getByRole("switch", { name: "Show partner's reactions" });
    expect(toggle.textContent).toContain("On");
  });

  it("has no axe violations with the menu open", async () => {
    vi.useRealTimers();
    renderChat(makeStore());
    openMenu();
    await expectNoAxeViolations();
  });
});

describe("reaction announcements", () => {
  it("announces a received reaction politely, but never the user's own", () => {
    const store = makeStore();
    renderChat(store);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Goodを送る" }));
      store.receive(reacted("r-1"));
    });
    expect(spoken()).toBe("");
    act(() => store.receive(partner(1, "laugh")));
    expect(spoken()).toBe("相手のリアクション: Laugh");
  });

  it("coalesces a burst: one at once, then only the latest after the gap", () => {
    const store = makeStore();
    renderChat(store);
    act(() => store.receive(partner(1, "good")));
    expect(spoken()).toBe("相手のリアクション: Good");
    act(() => {
      store.receive(partner(2, "heart"));
      store.receive(partner(3, "celebrate"));
      store.receive(partner(4, "pop"));
    });
    expect(spoken()).toBe("相手のリアクション: Good");
    act(() => vi.advanceTimersByTime(REACTION_ANNOUNCE_GAP_MS - 1));
    expect(spoken()).toBe("相手のリアクション: Good");
    act(() => vi.advanceTimersByTime(1));
    expect(spoken()).toBe("相手のリアクション: POP");
    // Nothing else is waiting.
    act(() => vi.advanceTimersByTime(REACTION_ANNOUNCE_GAP_MS * 3));
    expect(spoken()).toBe("相手のリアクション: POP");
  });

  it("lets a message go first and never replaces it right away", () => {
    const store = makeStore();
    const view = render(<LocaleProvider initial="ja">{page(store)}</LocaleProvider>);
    const message: ChatMessage = { author: "partner", key: "p1", text: "hi", sentAt: 1 };
    view.rerender(<LocaleProvider initial="ja">{page(store, [message])}</LocaleProvider>);
    expect(spoken()).toBe("相手: hi");
    act(() => store.receive(partner(1, "heart")));
    expect(spoken()).toBe("相手: hi");
    act(() => vi.advanceTimersByTime(REACTION_ANNOUNCE_GAP_MS));
    expect(spoken()).toBe("相手のリアクション: Heart");
  });

  it("drops a waiting announcement when reactions are turned off, and leaves no timer", () => {
    const store = makeStore();
    renderChat(store);
    act(() => {
      store.receive(partner(1, "good"));
      store.receive(partner(2, "pop"));
    });
    act(() => store.setShowReceived(false));
    act(() => vi.advanceTimersByTime(REACTION_ANNOUNCE_GAP_MS * 2));
    expect(spoken()).toBe("相手のリアクション: Good");
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("announces in the current language", () => {
    const store = makeStore();
    renderChat(store, "en");
    act(() => store.receive(partner(1, "celebrate")));
    expect(spoken()).toBe("Partner reacted: Celebrate");
  });
});
