import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/client/App";
import { FAREWELL_COPY } from "../../../src/client/features/chat/farewell";
import {
  type MatchAlerts,
  resetMatchAlertsForTests,
} from "../../../src/client/features/notify/alerts";
import type { SessionCheck } from "../../../src/client/features/session/checkSession";
import { PARTING_WORDS_WINDOW_MS } from "../../../src/client/features/session/useChatFlow";
import {
  resetTranslationSettingsForTests,
  setTranslationSettings,
} from "../../../src/client/features/translation/settings";
import type {
  TurnstileApi,
  TurnstileRenderOptions,
} from "../../../src/client/features/turnstile/loadTurnstile";
import { LIMITS } from "../../../src/config/limits";
import { PROTOCOL_VERSION as v, websocketUrl } from "../../../src/shared/protocol";
import { FakeWebSocket } from "./fake-socket";

const MATCH_A = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const MATCH_B = "5f4e3d2c-1b0a-4f9e-8d7c-6b5a4f3e2d1c";

let widgets: TurnstileRenderOptions[];
let checkSession: ReturnType<typeof vi.fn<() => Promise<SessionCheck>>>;
let reload: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  FakeWebSocket.reset();
  widgets = [];
  const api: TurnstileApi = {
    render: vi.fn((_el: HTMLElement, options: TurnstileRenderOptions) => {
      widgets.push(options);
      return `w${widgets.length}`;
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  window.turnstile = api;
  checkSession = vi.fn(async () => "valid" as const);
  reload = vi.fn();
});
afterEach(() => {
  cleanup();
  delete window.turnstile;
  vi.useRealTimers();
});

function renderApp() {
  return render(
    <App
      path="/"
      flow={{
        createSocket: (url) => new FakeWebSocket(url) as unknown as WebSocket,
        checkSession,
        reload,
      }}
      verification={{
        siteKey: "test-sitekey",
        createSession: async () => ({ ok: true, sessionExpiresAt: Date.now() + 60_000 }),
      }}
    />,
  );
}

/** Landing → consent → CTA → Turnstile → session → socket opened. */
async function startChatFlow() {
  const user = userEvent.setup();
  renderApp();
  await user.click(screen.getByRole("button", { name: "はじめる" }));
  await waitFor(() => expect(widgets.length).toBeGreaterThan(0));
  await act(async () => {
    widgets.at(-1)?.callback?.("token-1");
  });
  await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1));
  const socket = FakeWebSocket.last;
  act(() => socket.open());
  return { user, socket };
}

function server(socket: FakeWebSocket, ...events: Parameters<FakeWebSocket["receive"]>[0][]) {
  act(() => {
    for (const event of events) socket.receive(event);
  });
}

async function matchInto(socket: FakeWebSocket, matchId: string) {
  server(
    socket,
    { v, type: "queue.waiting", expiresAt: Date.now() + LIMITS.queueTimeoutMs },
    { v, type: "match.found", matchId, partner: {} },
  );
  await screen.findByRole("heading", { level: 1, name: "匿名の相手" });
}

function heading() {
  return screen.getByRole("heading", { level: 1 });
}

function composer() {
  return screen.getByRole("textbox", { name: "メッセージ" }) as HTMLTextAreaElement;
}

describe("optional profile", () => {
  it("joins with the top-screen profile and shows the partner's", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.type(screen.getByLabelText("ニックネーム"), "そら");
    await user.click(screen.getByRole("button", { name: "はじめる" }));
    await waitFor(() => expect(widgets.length).toBeGreaterThan(0));
    await act(async () => {
      widgets.at(-1)?.callback?.("token-1");
    });
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1));
    const socket = FakeWebSocket.last;
    act(() => socket.open());
    expect(socket.events()).toEqual([
      { v, type: "queue.join", profile: { nickname: "そら" }, locale: "ja" },
    ]);

    server(
      socket,
      { v, type: "queue.waiting", expiresAt: Date.now() + LIMITS.queueTimeoutMs },
      { v, type: "match.found", matchId: MATCH_A, partner: { nickname: "うみ", region: "JP" } },
    );
    await screen.findByRole("heading", { level: 1, name: "うみ" });
    expect(screen.getByText(/日本/)).toBeTruthy();
  });

  it("sends the chosen display language as the matching hint", async () => {
    localStorage.setItem("chatpop.locale", "en");
    try {
      const user = userEvent.setup();
      renderApp();
      await user.click(screen.getByRole("button", { name: "Start" }));
      await waitFor(() => expect(widgets.length).toBeGreaterThan(0));
      await act(async () => {
        widgets.at(-1)?.callback?.("token-1");
      });
      await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1));
      const socket = FakeWebSocket.last;
      act(() => socket.open());
      expect(socket.events()).toEqual([{ v, type: "queue.join", locale: "en" }]);
    } finally {
      localStorage.clear();
    }
  });

  it("joins without a profile when nothing was entered, with the display language as a hint", async () => {
    const { socket } = await startChatFlow();
    expect(socket.events()).toEqual([{ v, type: "queue.join", locale: "ja" }]);
  });

  // TRANS-02: the sender's consent to translation goes with the profile, only when it is on.
  it("adds the translation consent to the profile when it is on", async () => {
    setTranslationSettings({ allow: true });
    try {
      const { socket } = await startChatFlow();
      expect(socket.events()).toEqual([
        { v, type: "queue.join", locale: "ja", profile: { allowTranslation: true } },
      ]);
    } finally {
      localStorage.clear();
      resetTranslationSettingsForTests();
    }
  });
});

// FAREWELL-01: a goodbye sent right before the partner leaves stays readable on the end screen.
describe("parting words", () => {
  async function chatThenPartnerLeaves(
    gapMs: number,
    reason: "partner_left" | "left" = "partner_left",
    text = FAREWELL_COPY.en.farewell,
  ) {
    const { socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    const start = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(start);
    server(socket, {
      v,
      type: "chat.message",
      matchId: MATCH_A,
      text,
      sentAt: start,
    });
    now.mockReturnValue(start + gapMs);
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason });
    now.mockRestore();
  }

  it("shows the partner's canned goodbye on the end screen, in the language they sent it", async () => {
    await chatThenPartnerLeaves(1_000);
    const quote = await screen.findByRole("figure", { name: "相手の最後のメッセージ" });
    expect(quote.textContent).toContain(FAREWELL_COPY.en.farewell);
  });

  it("never keeps typed text: only the canned goodbyes survive the chat", async () => {
    await chatThenPartnerLeaves(500, "partner_left", "typed-parting-text-q2w");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("figure")).toBeNull();
    expect(screen.queryByText("typed-parting-text-q2w")).toBeNull();
  });

  it("does not show an older message as parting words", async () => {
    await chatThenPartnerLeaves(PARTING_WORDS_WINDOW_MS + 1);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("figure")).toBeNull();
  });

  it("does not show it when the chat ended another way", async () => {
    await chatThenPartnerLeaves(500, "left");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("figure")).toBeNull();
  });
});

describe("connecting and matching", () => {
  // NOTIFY-01: the flow tells the match alerts about each match once; they decide what to play or show.
  it("hands each match to the alerts with the display language", async () => {
    const matchFound = vi.fn<MatchAlerts["matchFound"]>();
    resetMatchAlertsForTests({ unlock: () => {}, matchFound });
    try {
      const { socket } = await startChatFlow();
      await matchInto(socket, MATCH_A);
      expect(matchFound).toHaveBeenCalledTimes(1);
      expect(matchFound).toHaveBeenCalledWith(MATCH_A, "ja");
    } finally {
      resetMatchAlertsForTests();
    }
  });

  it(`opens exactly the shared /api/ws?v=${v} URL and joins the queue once the socket is open`, async () => {
    const { socket } = await startChatFlow();
    expect(socket.url).toBe(websocketUrl(window.location));
    expect(new URL(socket.url).search).toBe(`?v=${v}`);
    expect(socket.types()).toEqual(["queue.join"]);
    expect(heading().textContent).toBe("誰かをさがしてるよ");
    // The landing page created a fresh session; no preflight is needed.
    expect(checkSession).not.toHaveBeenCalled();
  });

  it("moves to the chat after match.found and renders partner text as plain text", async () => {
    const { socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    // Focus moves to the heading after it renders; wait for it rather than asserting in the same tick.
    await waitFor(() => expect(document.activeElement).toBe(heading()));

    server(socket, {
      v,
      type: "chat.message",
      matchId: MATCH_A,
      text: "<img src=x onerror=alert(1)>partner-plain-zq7",
      sentAt: Date.now(),
    });
    expect(screen.getByText("<img src=x onerror=alert(1)>partner-plain-zq7")).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("delivers chat events that arrive during the match transition", async () => {
    const { socket } = await startChatFlow();
    server(
      socket,
      { v, type: "match.found", matchId: MATCH_A, partner: {} },
      { v, type: "chat.message", matchId: MATCH_A, text: "early-bird-k3x", sentAt: Date.now() },
    );
    await screen.findByRole("heading", { level: 1, name: "匿名の相手" });
    expect(await screen.findByText("early-bird-k3x")).toBeTruthy();
  });

  it("sends chat events for the current match and marks own messages sent on ack", async () => {
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    await user.type(composer(), "own-hello-p9w{Enter}");
    const sendEvent = socket.events().find((e) => e.type === "chat.send");
    expect(sendEvent).toMatchObject({ type: "chat.send", matchId: MATCH_A, text: "own-hello-p9w" });
    if (sendEvent?.type !== "chat.send") throw new Error("no chat.send");
    server(socket, {
      v,
      type: "chat.ack",
      matchId: MATCH_A,
      clientMsgId: sendEvent.clientMsgId,
      sentAt: Date.now(),
    });
    expect(screen.getByText("own-hello-p9w")).toBeTruthy();
  });

  it("leaves a match that crossed the user's cancel instead of opening the chat", async () => {
    const { user, socket } = await startChatFlow();
    server(socket, { v, type: "queue.waiting", expiresAt: Date.now() + 1000 });
    await user.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(socket.types()).toEqual(["queue.join", "queue.cancel"]);

    server(
      socket,
      { v, type: "match.found", matchId: MATCH_A, partner: {} },
      { v, type: "error", code: "invalid_state", fatal: false, rejected: "queue.cancel" },
    );
    expect(socket.events().at(-1)).toEqual({ v, type: "chat.leave", matchId: MATCH_A });
    expect(heading().textContent).toBe("さがすのをやめました");
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "left" });
    expect(heading().textContent).toBe("さがすのをやめました");
    expect(screen.queryByRole("textbox", { name: "メッセージ" })).toBeNull();
  });

  it("cancels locally when the socket never opened", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole("button", { name: "はじめる" }));
    await waitFor(() => expect(widgets.length).toBeGreaterThan(0));
    await act(async () => {
      widgets.at(-1)?.callback?.("token-1");
    });
    const socket = FakeWebSocket.last;
    await user.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(socket.closedByClient).toBe(1000);
    expect(heading().textContent).toBe("さがすのをやめました");
  });
});

describe("ending a chat", () => {
  it("discards the conversation and the composer draft when the chat ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    server(socket, {
      v,
      type: "chat.message",
      matchId: MATCH_A,
      text: "old-convo-r8t",
      sentAt: Date.now(),
    });
    await user.type(composer(), "unsent-draft-m4v");

    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "partner_left" });
    expect(heading().textContent).toBe("相手が会話を終了しました");
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(screen.queryByText("old-convo-r8t")).toBeNull();
    expect(screen.queryByText("unsent-draft-m4v")).toBeNull();

    // "Search again" waits for the requeue cooldown, then joins on the same connection.
    const again = screen.getByRole("button", { name: "もう一度さがす" });
    expect(again.getAttribute("aria-disabled")).toBe("true");
    await act(async () => {
      vi.advanceTimersByTime(LIMITS.requeueCooldownMs);
    });
    expect(again.getAttribute("aria-disabled")).toBeNull();
    await user.click(again);
    expect(socket.types().at(-1)).toBe("queue.join");
    expect(FakeWebSocket.instances).toHaveLength(1);

    await matchInto(socket, MATCH_B);
    expect(composer().value).toBe("");
    expect(screen.queryByText("old-convo-r8t")).toBeNull();
  });

  it("Next leaves once, shows the waiting screen at once and joins after the cooldown (UI-08)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    await user.type(composer(), "unsent-draft-n3x");
    const joinsBefore = socket.types().filter((type) => type === "queue.join").length;

    const next = screen.getByRole("button", { name: "次の相手をさがす" });
    await user.click(next);
    // Straight to the waiting screen: no confirmation, no end screen, the draft is gone.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("相手が会話を終了しました")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "メッセージ" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(socket.types().filter((type) => type === "chat.leave")).toHaveLength(1);

    // The server confirms the leave; nothing joins before the cooldown has passed.
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "left" });
    expect(screen.queryByText("相手が会話を終了しました")).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(LIMITS.requeueCooldownMs - 100);
    });
    expect(socket.types().filter((type) => type === "queue.join")).toHaveLength(joinsBefore);
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(socket.types().filter((type) => type === "queue.join")).toHaveLength(joinsBefore + 1);
    expect(socket.types().filter((type) => type === "chat.leave")).toHaveLength(1);
    expect(FakeWebSocket.instances).toHaveLength(1);

    await matchInto(socket, MATCH_B);
    expect(composer().value).toBe("");
  });

  it("Next waits for the cooldown from chat.ended when it arrives late", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    const joinsBefore = socket.types().filter((type) => type === "queue.join").length;
    await user.click(screen.getByRole("button", { name: "次の相手をさがす" }));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "left" });
    await act(async () => {
      vi.advanceTimersByTime(LIMITS.requeueCooldownMs - 100);
    });
    // Still within the cooldown counted from the server's chat.ended.
    expect(socket.types().filter((type) => type === "queue.join")).toHaveLength(joinsBefore);
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(socket.types().filter((type) => type === "queue.join")).toHaveLength(joinsBefore + 1);
  });

  it("goes back to cooldown when the server rate-limits the requeue", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "left" });
    await act(async () => {
      vi.advanceTimersByTime(LIMITS.requeueCooldownMs);
    });
    await user.click(screen.getByRole("button", { name: "もう一度さがす" }));
    expect(screen.getByRole("button", { name: "さがしています…" })).toBeTruthy();
    server(socket, {
      v,
      type: "error",
      code: "rate_limited",
      fatal: false,
      rejected: "queue.join",
      retryAfterMs: 2000,
    });
    expect(
      screen.getByRole("button", { name: "もう一度さがす" }).getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("shows a lost connection as ended, never as a restored chat", async () => {
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    server(socket, {
      v,
      type: "chat.message",
      matchId: MATCH_A,
      text: "before-drop-h2n",
      sentAt: Date.now(),
    });
    act(() => socket.serverClose(1006));

    expect(heading().textContent).toBe("接続が切れました");
    expect(screen.queryByText("before-drop-h2n")).toBeNull();
    expect(
      screen.getByText("接続が切れたため、この相手の通報やブロックはできません。"),
    ).toBeTruthy();
    // Nothing reconnects by itself.
    expect(FakeWebSocket.instances).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "もう一度さがす" }));
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
    expect(checkSession).toHaveBeenCalledTimes(1);
    const next = FakeWebSocket.last;
    act(() => next.open());
    expect(next.types()).toEqual(["queue.join"]);
    await matchInto(next, MATCH_B);
    expect(screen.queryByText("before-drop-h2n")).toBeNull();
  });

  it("closes the connection on home and starts over at the landing page", async () => {
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "partner_disconnected" });
    await user.click(screen.getByRole("button", { name: "ホームへ" }));
    expect(socket.closedByClient).toBe(1000);
    expect(screen.getByRole("button", { name: "はじめる" })).toBeTruthy();
  });

  it("sends block and report for the last match from the end screen", async () => {
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "partner_left" });
    await user.click(screen.getByRole("button", { name: "ブロック" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      Array.from(dialog.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("ブロック"),
      ) as HTMLButtonElement,
    );
    expect(socket.events().at(-1)).toEqual({ v, type: "chat.block", matchId: MATCH_A });
    server(socket, { v, type: "chat.blocked", matchId: MATCH_A });
    expect(screen.queryByRole("button", { name: "ブロック" })).toBeNull();
  });
});

describe("errors and reconnecting", () => {
  it("does not reconnect after session_replaced until the user takes over", async () => {
    const { user, socket } = await startChatFlow();
    act(() => socket.fatal("session_replaced"));
    expect(heading().textContent).toBe("別のタブで開かれています");
    expect(FakeWebSocket.instances).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "このタブで使う" }));
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
    act(() => FakeWebSocket.last.open());
    expect(FakeWebSocket.last.types()).toEqual(["queue.join"]);
  });

  it("sends an expired session back to the landing page to verify again", async () => {
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    act(() => socket.fatal("session_expired"));
    expect(heading().textContent).toBe("もう一度はじめてください");
    await user.click(screen.getByRole("button", { name: "もう一度はじめる" }));
    expect(screen.getByRole("button", { name: "はじめる" })).toBeTruthy();
  });

  it("treats a fatal close code without its frame like the frame", async () => {
    const { socket } = await startChatFlow();
    act(() => socket.serverClose(4503));
    expect(heading().textContent).toBe("ただいま休止中です");
    expect(screen.queryByRole("button", { name: /もう一度/ })).toBeNull();
  });

  it("reloads the app on unsupported_version", async () => {
    const { user, socket } = await startChatFlow();
    act(() => socket.fatal("unsupported_version"));
    await user.click(screen.getByRole("button", { name: "再読み込みする" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["invalid", "もう一度はじめてください"],
    ["unavailable", "ただいま休止中です"],
    ["failed", "接続が切れました"],
  ] as const)("reports a %s preflight without opening a socket", async (result, title) => {
    const { user, socket } = await startChatFlow();
    act(() => socket.serverClose(1006));
    checkSession.mockResolvedValueOnce(result);
    await user.click(screen.getByRole("button", { name: "もう一度さがす" }));
    await waitFor(() => expect(heading().textContent).toBe(title));
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("waits for server_busy's retryAfterMs before reconnecting", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, socket } = await startChatFlow();
    act(() => socket.fatal("server_busy", 5000));
    expect(heading().textContent).toBe("いまは混み合っています");
    await user.click(screen.getByRole("button", { name: "もう一度さがす" }));
    expect(checkSession).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
  });

  it("ignores frames that fail the shared schema by ending the connection", async () => {
    const { socket } = await startChatFlow();
    act(() =>
      socket.receiveRaw(JSON.stringify({ v, type: "match.found", matchId: "m1", partner: {} })),
    );
    expect(heading().textContent).toBe("接続が切れました");
    expect(socket.closedByClient).toBe(1000);
  });
});

describe("POP reactions (#83)", () => {
  it("sends a reaction for the current match and draws both sides' reactions from the socket", async () => {
    const { user, socket } = await startChatFlow();
    await matchInto(socket, MATCH_A);
    await user.click(screen.getByRole("button", { name: "Goodを送る" }));
    const react = socket.events().find((e) => e.type === "chat.react");
    expect(react).toMatchObject({ type: "chat.react", matchId: MATCH_A, reaction: "good" });
    if (react?.type !== "chat.react") throw new Error("no chat.react");
    // Nothing is drawn before the server accepts it.
    expect(document.querySelectorAll("[data-reaction]")).toHaveLength(0);
    server(
      socket,
      {
        v,
        type: "chat.reacted",
        matchId: MATCH_A,
        clientReactionId: react.clientReactionId,
        reaction: "good",
        sentAt: Date.now(),
      },
      {
        v,
        type: "chat.reaction",
        matchId: MATCH_A,
        reactionId: "00000000-0000-4000-8000-000000000001",
        reaction: "heart",
        sentAt: Date.now(),
      },
    );
    expect(
      [...document.querySelectorAll("[data-reaction]")].map((n) => n.getAttribute("data-reaction")),
    ).toEqual(["good", "heart"]);
    // The conversation is untouched by reactions.
    expect(screen.queryByText("good")).toBeNull();
  });

  it("delivers reactions that arrive during the match transition and clears them when the chat ends", async () => {
    const { socket } = await startChatFlow();
    server(
      socket,
      { v, type: "match.found", matchId: MATCH_A, partner: {} },
      {
        v,
        type: "chat.reaction",
        matchId: MATCH_A,
        reactionId: "00000000-0000-4000-8000-000000000002",
        reaction: "pop",
        sentAt: Date.now(),
      },
    );
    await screen.findByRole("heading", { level: 1, name: "匿名の相手" });
    expect(document.querySelectorAll('[data-reaction="pop"]')).toHaveLength(1);
    server(socket, { v, type: "chat.ended", matchId: MATCH_A, reason: "partner_left" });
    await waitFor(() => expect(document.querySelectorAll("[data-reaction]")).toHaveLength(0));
    expect(screen.queryByRole("button", { name: "Goodを送る" })).toBeNull();
  });
});
