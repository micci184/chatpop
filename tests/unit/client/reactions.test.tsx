import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REACTION_COPY } from "../../../src/client/features/reactions/copy";
import {
  createReactionStore,
  nextReactionAt,
  REDUCED_MOTION_MS,
  type ReactionStore,
  type ReactionStoreOptions,
  reactionDurationMs,
} from "../../../src/client/features/reactions/store";
import { LocaleProvider } from "../../../src/client/i18n/locale";
import { ChatPage } from "../../../src/client/pages/ChatPage";
import { LIMITS } from "../../../src/config/limits";
import { PROTOCOL_VERSION as v } from "../../../src/shared/protocol";
import type { ClientEvent, Reaction } from "../../../src/shared/types";
import { expectNoAxeViolations } from "./axe";

// POP Reactions on the client (#83): the store (send, draw on ack, de-duplication, the concurrency
// cap, the courtesy throttle, cleanup) and the chat screen's buttons and overlay.

const MATCH = "0b7c1f3e-2a4d-4c6e-8f10-123456789abc";
const OTHER_MATCH = "1b7c1f3e-2a4d-4c6e-8f10-123456789abc";
const REACTION_ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let sent: ClientEvent[];
let reducedMotion: boolean;
let ids: number;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
  sent = [];
  reducedMotion = false;
  ids = 0;
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") && reducedMotion,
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
});

function makeStore(options: Partial<ReactionStoreOptions> = {}): ReactionStore {
  return createReactionStore({
    matchId: MATCH,
    send: (event) => sent.push(event),
    createId: () => `r-${++ids}`,
    reducedMotion: () => reducedMotion,
    ...options,
  });
}

const reacted = (clientReactionId: string, reaction: Reaction = "pop", matchId = MATCH) =>
  ({ v, type: "chat.reacted", matchId, clientReactionId, reaction, sentAt: 1 }) as const;
const partner = (n: number, reaction: Reaction = "heart", matchId = MATCH) =>
  ({ v, type: "chat.reaction", matchId, reactionId: REACTION_ID(n), reaction, sentAt: 1 }) as const;

describe("reaction store", () => {
  it("sends chat.react for the current match and draws it only when the server accepts it", () => {
    const store = makeStore();
    expect(store.react("good")).toBe(true);
    expect(sent).toEqual([
      { v, type: "chat.react", matchId: MATCH, clientReactionId: "r-1", reaction: "good" },
    ]);
    expect(store.getSnapshot().active).toEqual([]);
    store.receive(reacted("r-1", "good"));
    expect(store.getSnapshot().active).toMatchObject([{ reaction: "good" }]);
  });

  it("never draws a refused reaction", () => {
    const store = makeStore();
    store.react("heart");
    store.receive({
      v,
      type: "error",
      code: "stale_match",
      fatal: false,
      rejected: "chat.react",
      clientReactionId: "r-1",
    });
    // A late or forged ack for the refused id draws nothing.
    store.receive(reacted("r-1"));
    expect(store.getSnapshot().active).toEqual([]);
  });

  it("draws each event once: a repeated ack, a repeated reactionId, another match", () => {
    const store = makeStore();
    store.react("good");
    store.receive(reacted("r-1", "good"));
    store.receive(reacted("r-1", "good"));
    store.receive(reacted("r-unknown", "good"));
    store.receive(partner(1));
    store.receive(partner(1));
    store.receive(partner(2, "pop", OTHER_MATCH));
    expect(store.getSnapshot().active.map((a) => a.reaction)).toEqual(["good", "heart"]);
  });

  it("forgets old ids within a bound and keeps drawing new ones", () => {
    const store = makeStore({ limits: { ...LIMITS, reactionMaxConcurrent: 1 } });
    for (let n = 1; n <= 100; n++) {
      store.receive(partner(n));
      const [item] = store.getSnapshot().active;
      if (item) store.finish(item.key);
    }
    // Still drawing (no growth assumptions beyond the bounded set).
    store.receive(partner(101));
    expect(store.getSnapshot().active).toHaveLength(1);
  });

  it("shows at most reactionMaxConcurrent at once, drops the rest and queues nothing", () => {
    const store = makeStore();
    for (let n = 1; n <= 5; n++) store.receive(partner(n));
    const active = store.getSnapshot().active;
    expect(active).toHaveLength(LIMITS.reactionMaxConcurrent);
    // Each in its own lane.
    expect(new Set(active.map((a) => a.slot)).size).toBe(active.length);
    for (const item of active) store.finish(item.key);
    expect(store.getSnapshot().active).toEqual([]);
    vi.advanceTimersByTime(10_000);
    expect(store.getSnapshot().active).toEqual([]);
  });

  it("removes an animation by its fallback timer when animationend never comes", () => {
    const store = makeStore();
    store.receive(partner(1, "pop"));
    vi.advanceTimersByTime(reactionDurationMs("pop", false) + 199);
    expect(store.getSnapshot().active).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot().active).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits the full minimum interval, then the rate window, from LIMITS", () => {
    const store = makeStore();
    expect(store.react("good")).toBe(true);
    expect(store.getSnapshot().waiting).toBe(true);
    expect(store.react("heart")).toBe(false);
    vi.advanceTimersByTime(LIMITS.reactionMinIntervalMs - 1);
    expect(store.getSnapshot().waiting).toBe(true);
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot().waiting).toBe(false);

    for (let i = 1; i < LIMITS.reactionRate.count; i++) {
      expect(store.react("pop")).toBe(true);
      vi.advanceTimersByTime(LIMITS.reactionMinIntervalMs);
    }
    // The budget is used up until the first one leaves the window.
    expect(store.getSnapshot().waiting).toBe(true);
    expect(store.react("pop")).toBe(false);
    const sentSoFar = sent.length;
    vi.advanceTimersByTime(
      LIMITS.reactionRate.windowMs - LIMITS.reactionRate.count * LIMITS.reactionMinIntervalMs,
    );
    expect(store.getSnapshot().waiting).toBe(false);
    expect(store.react("pop")).toBe(true);
    expect(sent).toHaveLength(sentSoFar + 1);
  });

  it("waits retryAfterMs after rate_limited", () => {
    const store = makeStore();
    store.receive({
      v,
      type: "error",
      code: "rate_limited",
      fatal: false,
      rejected: "chat.react",
      retryAfterMs: 4_000,
    });
    expect(store.getSnapshot().waiting).toBe(true);
    vi.advanceTimersByTime(3_999);
    expect(store.react("good")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(store.react("good")).toBe(true);
  });

  it("ignores rejections of other events", () => {
    const store = makeStore();
    store.receive({
      v,
      type: "error",
      code: "rate_limited",
      fatal: false,
      rejected: "chat.send",
      clientMsgId: "m-1",
      retryAfterMs: 4_000,
    });
    expect(store.getSnapshot().waiting).toBe(false);
  });

  it("stops on chat.ended for its match: no animation, timer or send remains", () => {
    const store = makeStore();
    store.react("good");
    store.receive(reacted("r-1"));
    store.receive(partner(1));
    store.receive({ v, type: "chat.ended", matchId: OTHER_MATCH, reason: "left" });
    expect(store.getSnapshot().active).toHaveLength(2);
    store.receive({ v, type: "chat.ended", matchId: MATCH, reason: "partner_left" });
    expect(store.getSnapshot()).toMatchObject({ active: [], waiting: false });
    expect(vi.getTimerCount()).toBe(0);
    store.receive(partner(2));
    expect(store.react("pop")).toBe(false);
    expect(store.getSnapshot().active).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it("uses a short fade under Reduced Motion and derives lengths from LIMITS", () => {
    expect(reactionDurationMs("good", false)).toBe(LIMITS.reactionAnimationMs);
    expect(reactionDurationMs("heart", false)).toBe(LIMITS.reactionAnimationMs);
    expect(reactionDurationMs("pop", false)).toBeLessThan(LIMITS.reactionAnimationMs);
    expect(reactionDurationMs("pop", true)).toBe(REDUCED_MOTION_MS);
    reducedMotion = true;
    const store = makeStore();
    store.receive(partner(1, "good"));
    expect(store.getSnapshot().active[0]?.durationMs).toBe(REDUCED_MOTION_MS);
  });

  it("nextReactionAt: interval after the last, window after the count-th newest", () => {
    const limits = {
      ...LIMITS,
      reactionMinIntervalMs: 700,
      reactionRate: { count: 3, windowMs: 10_000 },
    };
    expect(nextReactionAt([], limits)).toBe(Number.NEGATIVE_INFINITY);
    expect(nextReactionAt([1_000], limits)).toBe(1_700);
    expect(nextReactionAt([1_000, 2_000, 3_000], limits)).toBe(11_000);
  });
});

// --- Chat screen ------------------------------------------------------------------------------

function renderChat(store: ReactionStore, locale: "ja" | "en" = "ja") {
  return render(
    <LocaleProvider initial={locale}>
      <ChatPage
        messages={[]}
        partnerTyping={false}
        onSend={(text) =>
          sent.push({ v, type: "chat.send", matchId: MATCH, clientMsgId: "m", text })
        }
        onRetry={() => {}}
        onTyping={() => {}}
        onLeave={() => {}}
        onNext={() => {}}
        onBlock={() => {}}
        onReport={() => {}}
        reactions={store}
      />
    </LocaleProvider>,
  );
}

const button = (name: string) => screen.getByRole("button", { name });

describe("reaction bar and overlay", () => {
  it("offers five labelled buttons in a group, in order, in Japanese and English", () => {
    const { unmount } = renderChat(makeStore());
    expect(screen.getByRole("group", { name: "リアクション" })).toBeTruthy();
    const group = screen.getByRole("group", { name: "リアクション" });
    expect([...group.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual([
      "Goodを送る",
      "Heartを送る",
      "Laughを送る",
      "Celebrateを送る",
      "POPを送る",
    ]);
    unmount();
    renderChat(makeStore(), "en");
    for (const name of ["Send Good", "Send Heart", "Send Laugh", "Send Celebrate", "Send POP"])
      expect(button(name)).toBeTruthy();
  });

  it("draws outline icons only: no emoji, images or text from the frame", () => {
    const store = makeStore();
    const { container } = renderChat(store);
    act(() => store.receive(partner(1, "heart")));
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(container.querySelectorAll("svg.lucide").length).toBeGreaterThanOrEqual(6);
  });

  it("sends on click without taking focus from the composer", () => {
    const store = makeStore();
    renderChat(store);
    const composer = screen.getByRole("textbox", { name: "メッセージ" });
    composer.focus();
    const good = button("Goodを送る");
    const down = fireEvent.pointerDown(good);
    expect(down).toBe(false); // default prevented: no blur, so the soft keyboard stays open
    fireEvent.click(good);
    expect(document.activeElement).toBe(composer);
    expect(sent).toEqual([
      { v, type: "chat.react", matchId: MATCH, clientReactionId: "r-1", reaction: "good" },
    ]);
  });

  it("works from the keyboard", async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const store = makeStore();
    renderChat(store);
    button("Heartを送る").focus();
    await user.keyboard("{Enter}");
    expect(sent).toMatchObject([{ type: "chat.react", reaction: "heart" }]);
  });

  it("while throttled: aria-disabled with a visible reason, clicks do nothing, messages still go", () => {
    const store = makeStore();
    renderChat(store);
    fireEvent.click(button("Goodを送る"));
    const pop = button("POPを送る");
    expect(pop.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(REACTION_COPY.ja.wait)).toBeTruthy();
    expect(pop.getAttribute("aria-describedby")).toBe(screen.getByText(REACTION_COPY.ja.wait).id);
    fireEvent.click(pop);
    expect(sent).toHaveLength(1);

    const composer = screen.getByRole("textbox", { name: "メッセージ" });
    fireEvent.change(composer, { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "送信" }));
    expect(sent.at(-1)).toMatchObject({ type: "chat.send", text: "hello" });

    act(() => vi.advanceTimersByTime(LIMITS.reactionMinIntervalMs));
    expect(pop.getAttribute("aria-disabled")).toBeNull();
    expect(screen.queryByText(REACTION_COPY.ja.wait)).toBeNull();
  });

  it("overlay: hidden from assistive technology, not hit-testable, removed on animationend", () => {
    const store = makeStore();
    const { container } = renderChat(store);
    act(() => {
      store.receive(partner(1, "good"));
      store.receive(partner(2, "pop"));
    });
    const nodes = container.querySelectorAll("[data-reaction]");
    expect([...nodes].map((n) => n.getAttribute("data-reaction"))).toEqual(["good", "pop"]);
    const layer = nodes[0]?.parentElement as HTMLElement;
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.className).toContain("pointer-events-none");
    expect(layer.className).toContain("overflow-hidden");
    expect(nodes[0]?.className).toContain("reaction-good");
    act(() => {
      fireEvent.animationEnd(nodes[0] as Element);
    });
    expect(container.querySelectorAll("[data-reaction]")).toHaveLength(1);
  });

  it("raises an own reaction from above the button that sent it, a received one from the lower right", () => {
    const store = makeStore();
    const { container } = renderChat(store);
    const rect = (left: number, width: number) =>
      ({
        left,
        width,
        top: 0,
        right: left + width,
        bottom: 0,
        height: 0,
        x: left,
        y: 0,
      }) as DOMRect;
    // happy-dom has no layout: give the overlay and the Heart button a box (overlay 10–410, button 200–248).
    const heart = button("Heartを送る");
    const layer = container.querySelector(
      "[aria-hidden='true'].pointer-events-none",
    ) as HTMLElement;
    vi.spyOn(layer, "getBoundingClientRect").mockReturnValue(rect(10, 400));
    vi.spyOn(heart, "getBoundingClientRect").mockReturnValue(rect(200, 48));
    fireEvent.click(heart);
    act(() => {
      store.receive(reacted("r-1", "heart"));
      store.receive(partner(1, "good"));
    });
    const [own, received] = [...container.querySelectorAll<HTMLElement>("[data-reaction]")];
    // Centred over the button: 200 + 24 − 10 − 28 = 186 px from the overlay's left edge.
    expect(own?.getAttribute("data-origin")).toBe("button");
    expect(own?.style.left).toBe("186px");
    expect(own?.className).not.toContain("right-5");
    expect(received?.getAttribute("data-origin")).toBe("corner");
    expect(received?.className).toContain("right-5");
  });

  it("falls back to the lower right when the button cannot be measured", () => {
    const store = makeStore();
    const { container } = renderChat(store);
    fireEvent.click(button("Goodを送る"));
    act(() => {
      store.receive(reacted("r-1", "good"));
    });
    const own = container.querySelector<HTMLElement>("[data-reaction]");
    expect(own?.getAttribute("data-origin")).toBe("corner");
    expect(own?.className).toContain("right-5");
  });

  it("gives every kind its own entrance animation and outline icon", () => {
    const store = makeStore();
    const { container } = renderChat(store);
    act(() => {
      // Three at a time (the drawing cap), so draw the five kinds in two batches.
      store.receive(partner(1, "good"));
      store.receive(partner(2, "heart"));
      store.receive(partner(3, "laugh"));
    });
    const classes = () =>
      [...container.querySelectorAll("[data-reaction]")].map((n) => n.className);
    expect(
      classes().map((c) => c.match(/reaction-(good|heart|laugh|celebrate|pop)\b/)?.[1]),
    ).toEqual(["good", "heart", "laugh"]);
    act(() => {
      for (const node of container.querySelectorAll("[data-reaction]"))
        fireEvent.animationEnd(node);
      store.receive(partner(4, "celebrate"));
      store.receive(partner(5, "pop"));
    });
    expect(
      classes().map((c) => c.match(/reaction-(good|heart|laugh|celebrate|pop)\b/)?.[1]),
    ).toEqual(["celebrate", "pop"]);
    for (const node of container.querySelectorAll("[data-reaction]"))
      expect(node.querySelector("svg.lucide")).not.toBeNull();
  });

  it("uses the static fade class under Reduced Motion", () => {
    reducedMotion = true;
    const store = makeStore();
    const { container } = renderChat(store);
    act(() => store.receive(partner(1, "pop")));
    const node = container.querySelector("[data-reaction]") as HTMLElement;
    expect(node.className).toContain("reaction-fade");
    expect(node.className).not.toContain("reaction-float");
  });

  it("leaves no nodes or timers after the chat ends", () => {
    const store = makeStore();
    const { container } = renderChat(store);
    act(() => {
      fireEvent.click(button("Goodを送る"));
      store.receive(reacted("r-1", "good"));
      store.receive(partner(1));
    });
    expect(container.querySelectorAll("[data-reaction]")).toHaveLength(2);
    act(() => store.receive({ v, type: "chat.ended", matchId: MATCH, reason: "left" }));
    expect(container.querySelectorAll("[data-reaction]")).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("has no axe violations with reactions on screen and while throttled", async () => {
    vi.useRealTimers();
    const store = makeStore();
    renderChat(store);
    act(() => {
      fireEvent.click(button("Goodを送る"));
      store.receive(partner(1));
    });
    await expectNoAxeViolations();
  });
});
