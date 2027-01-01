import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/client/App";
import { LANDING_COPY } from "../../../src/client/features/landing/copy";
import type {
  TurnstileApi,
  TurnstileRenderOptions,
} from "../../../src/client/features/turnstile/loadTurnstile";
import { LandingPage } from "../../../src/client/pages/LandingPage";
import { DRAFT_NOTICE } from "../../../src/client/pages/LegalPage";
import { BRANDING } from "../../../src/config/branding";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { FakeWebSocket } from "./fake-socket";

/** Opens the display-language switch (top right) and picks a language by its own name. */
async function switchLanguage(user: ReturnType<typeof userEvent.setup>, from: string, to: string) {
  await user.click(screen.getByRole("button", { name: new RegExp(`\\(${from}\\)$`) }));
  await user.click(screen.getByRole("button", { name: to }));
}

/** A stand-in for the Turnstile global: records widgets so tests can fire their callbacks. */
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
  return { api, widgets };
}

/** Types into a searchable combobox (UI-09) and clicks the option named `option`. */
async function choose(
  user: ReturnType<typeof userEvent.setup>,
  field: string | RegExp,
  text: string,
  option: string,
): Promise<void> {
  const input = screen.getByRole("combobox", { name: field });
  await user.clear(input);
  await user.type(input, text);
  await user.click(await screen.findByRole("option", { name: option }));
}

let turnstile: ReturnType<typeof installTurnstile>;

beforeEach(() => {
  document.title = "initial";
  window.history.replaceState(null, "", "/");
  turnstile = installTurnstile();
  FakeWebSocket.reset();
  vi.stubGlobal("WebSocket", FakeWebSocket);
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

/** Waits for the widget to render, then completes it with `token`. */
async function passTurnstile(token = "token-1") {
  await waitFor(() => expect(turnstile.widgets.length).toBeGreaterThan(0));
  await act(async () => {
    turnstile.widgets.at(-1)?.callback?.(token);
  });
}

function getCta() {
  return screen.getByRole("button", { name: "はじめる" }) as HTMLButtonElement;
}

describe("LandingPage", () => {
  it("renders the logo heading, the headline, the CTA and the consent line only", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "chatpop" })).toBeTruthy();
    expect(screen.getByText(BRANDING.taglineJa)).toBeTruthy();
    expect(screen.getByText(LANDING_COPY.consent)).toBeTruthy();
    // The usage rules moved to the top of each conversation; no online count is shown.
    expect(screen.queryByRole("list", { name: /はじめる前に/ })).toBeNull();
    expect(screen.queryByText(/オンライン|人が/)).toBeNull();
  });

  it("hides its only icon (the CTA arrow) from assistive tech", () => {
    const { container } = render(<LandingPage onStart={() => {}} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("focusable")).toBe("false");
  });

  it("sets the document title", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(document.title).toBe("chatpop");
  });

  it("treats starting as consent: no checkbox, the CTA is described by the consent line", async () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    const cta = getCta();
    const line = document.getElementById(cta.getAttribute("aria-describedby") ?? "");
    expect(line?.textContent).toBe(LANDING_COPY.consent);
    await userEvent.click(cta);
    await passTurnstile();
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("links to Terms, Privacy and Contact, not to the repository", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(screen.getByRole("link", { name: "利用規約" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "プライバシーポリシー" }).getAttribute("href")).toBe(
      "/privacy",
    );
    expect(screen.getByRole("link", { name: "お問い合わせ" }).getAttribute("href")).toBe(
      "/contact",
    );
    // The repository is for developers; the service pages do not link to it.
    expect(screen.queryByRole("link", { name: /ソースコード|GitHub/ })).toBeNull();
  });

  it("can be completed with the keyboard alone", async () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);

    // Reading order: display language, the optional profile fields, then the CTA.
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "日本語 (表示言語)" }));
    for (const name of ["ニックネーム", "年代", "国・地域"]) {
      await userEvent.tab();
      expect(document.activeElement).toBe(screen.getByLabelText(name));
    }
    await userEvent.tab();
    expect(document.activeElement).toBe(getCta());
    await userEvent.keyboard("{Enter}");
    // Focus stays on the CTA while the check runs.
    expect(document.activeElement).toBe(getCta());
    expect(getCta().getAttribute("aria-disabled")).toBe("true");
    await passTurnstile();
    expect(onStart).toHaveBeenCalledTimes(1);
    // Nothing entered: the chat starts with an empty profile.
    expect(onStart).toHaveBeenCalledWith({});

    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: /POP Passport/ }));
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /^相手が見つかったときのお知らせ/ }),
    );
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^翻訳/ }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^テーマ/ }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /chatpopをシェア/ }));
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe("利用規約");
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe("プライバシーポリシー");
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "お問い合わせ" }));
  });
});

describe("LandingPage: optional profile and display language", () => {
  afterEach(() => localStorage.clear());

  it("starts with the profile the user filled in, trimmed, leaving unset fields out", async () => {
    const onStart = vi.fn();
    const user = userEvent.setup();
    render(<LandingPage onStart={onStart} />);
    await user.type(screen.getByLabelText("ニックネーム"), "  そら  ");
    await user.selectOptions(screen.getByLabelText("年代"), "20s");
    await user.click(getCta());
    await passTurnstile();
    expect(onStart).toHaveBeenCalledWith({ nickname: "そら", ageGroup: "20s" });
    // No conversation-language field any more (MATCH-01).
    expect(screen.queryByLabelText("会話言語")).toBeNull();
  });

  it("offers the subdivision only for the chosen country and resets it when the country changes", async () => {
    const onStart = vi.fn();
    const user = userEvent.setup();
    render(<LandingPage onStart={onStart} />);
    const second = () => screen.getAllByRole("combobox")[2] as HTMLInputElement;
    // No country yet: the second field says why it is disabled.
    expect(second().disabled).toBe(true);
    expect(second().labels?.[0]?.textContent).toBe("都道府県・州など");
    expect(second().placeholder).toBe("先に国・地域を選択");

    await choose(user, "国・地域", "日本", "日本");
    const prefecture = await screen.findByRole("combobox", { name: "都道府県" });
    await waitFor(() => expect((prefecture as HTMLInputElement).disabled).toBe(false));
    // 47 prefectures plus "not set", in the customary order.
    await user.click(prefecture);
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options).toHaveLength(48);
    expect(options[0]?.textContent).toBe("選ばない");
    expect(options[1]?.textContent).toBe("北海道");
    await user.click(screen.getByRole("option", { name: "沖縄県" }));

    await choose(user, "国・地域", "アメリカ", "アメリカ合衆国");
    const state = (await screen.findByRole("combobox", { name: "州・特別区" })) as HTMLInputElement;
    await waitFor(() => expect(state.disabled).toBe(false));
    expect(state.value).toBe("");

    // A country without subdivision data, and "other": country only.
    await choose(user, "国・地域", "VA", "バチカン市国");
    expect(second().disabled).toBe(true);
    expect(second().placeholder).toBe("選択肢なし");
    await choose(user, "国・地域", "その他", "その他");
    expect(second().disabled).toBe(true);

    await choose(user, "国・地域", "JP", "日本");
    await waitFor(() => expect(second().disabled).toBe(false));
    await choose(user, /^都道府県$/, "東京", "東京都");
    await user.click(getCta());
    await passTurnstile();
    expect(onStart).toHaveBeenCalledWith({ region: "JP", subdivision: "JP-13" });
  });

  it("clearing the country clears the subdivision and starts without either", async () => {
    const onStart = vi.fn();
    const user = userEvent.setup();
    render(<LandingPage onStart={onStart} />);
    await choose(user, "国・地域", "日本", "日本");
    await waitFor(() =>
      expect(
        (screen.getByRole("combobox", { name: "都道府県" }) as HTMLInputElement).disabled,
      ).toBe(false),
    );
    await choose(user, "都道府県", "東京", "東京都");
    await user.click(screen.getAllByRole("button", { name: "選択を解除" })[0] as HTMLElement);
    const country = screen.getByRole("combobox", { name: "国・地域" }) as HTMLInputElement;
    expect(country.value).toBe("");
    expect(document.activeElement).toBe(country);
    expect((screen.getAllByRole("combobox")[2] as HTMLInputElement).disabled).toBe(true);
    await user.click(getCta());
    await passTurnstile();
    expect(onStart).toHaveBeenCalledWith({});
  });

  it("keeps the country and subdivision across a display-language switch, with names in the new language", async () => {
    const user = userEvent.setup();
    render(<App path="/" />);
    await choose(user, "国・地域", "日本", "日本");
    const prefecture = await screen.findByRole("combobox", { name: "都道府県" });
    await waitFor(() => expect((prefecture as HTMLInputElement).disabled).toBe(false));
    await choose(user, "都道府県", "東京", "東京都");
    await switchLanguage(user, "表示言語", "English");
    const country = screen.getByRole("combobox", { name: "Country / region" }) as HTMLInputElement;
    expect(country.value).toBe("Japan");
    const english = (await screen.findByRole("combobox", {
      name: "Prefecture",
    })) as HTMLInputElement;
    await waitFor(() => expect(english.value).toBe("Tokyo"));
  });

  it("does not start with an invalid nickname, and says why next to the field", async () => {
    const onStart = vi.fn();
    const user = userEvent.setup();
    render(<LandingPage onStart={onStart} />);
    const field = screen.getByLabelText("ニックネーム");
    await user.type(field, "あ".repeat(17));
    await user.click(getCta());
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field);
    expect(turnstile.widgets).toHaveLength(0);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("switches the display language from the top right and remembers it", async () => {
    const user = userEvent.setup();
    render(<App path="/" />);
    const trigger = screen.getByRole("button", { name: "日本語 (表示言語)" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await user.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const list = document.getElementById(
      trigger.getAttribute("aria-controls") ?? "",
    ) as HTMLElement;
    // Every shipped language is offered, each named in itself and marked with its language; the
    // current one has focus and aria-current.
    const entries = [...list.querySelectorAll("button")];
    expect(entries.map((b) => [b.textContent, b.lang])).toEqual([
      ["日本語", "ja"],
      ["English", "en"],
      ["한국어", "ko"],
      ["简体中文", "zh-Hans"],
      ["繁體中文", "zh-Hant"],
      ["Español", "es"],
      ["Français", "fr"],
      ["ไทย", "th"],
    ]);
    expect(entries.filter((b) => b.getAttribute("aria-current") === "true")).toEqual([entries[0]]);
    expect(document.activeElement).toBe(entries[0]);
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
    expect(screen.getByText(BRANDING.tagline)).toBeTruthy();
    expect(screen.getByLabelText("Nickname")).toBeTruthy();
    // Closed again, with focus back on the switch, which now names the new language.
    expect(list.isConnected).toBe(false);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "English (Display language)" }),
    );
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("chatpop.locale")).toBe("en");
  });

  it("works the language list with the keyboard and closes it on Escape, Tab or a click outside", async () => {
    const user = userEvent.setup();
    render(<App path="/" />);
    const trigger = screen.getByRole("button", { name: "日本語 (表示言語)" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement?.textContent).toBe("日本語");
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement?.textContent).toBe("ไทย");
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("日本語");
    await user.keyboard("{End}{ArrowUp}");
    expect(document.activeElement?.textContent).toBe("Français");
    await user.keyboard("{Home}{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("English");
    await user.keyboard("{Escape}");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(document.documentElement.lang).toBe("ja");

    await user.click(trigger);
    await user.click(screen.getByLabelText("ニックネーム"));
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    await user.click(trigger);
    await user.keyboard("{ArrowDown}{Enter}");
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("chatpop.locale")).toBe("en");
  });

  it("keeps the typed profile across a switch and opens no connection", async () => {
    const user = userEvent.setup();
    render(<App path="/" />);
    await user.type(screen.getByLabelText("ニックネーム"), "ぽぷ");
    await user.selectOptions(screen.getByLabelText("年代"), "20s");
    await switchLanguage(user, "表示言語", "English");
    expect((screen.getByLabelText("Nickname") as HTMLInputElement).value).toBe("ぽぷ");
    expect((screen.getByLabelText("Age") as HTMLSelectElement).value).toBe("20s");
    await switchLanguage(user, "Display language", "日本語");
    expect((screen.getByLabelText("ニックネーム") as HTMLInputElement).value).toBe("ぽぷ");
    expect(document.documentElement.lang).toBe("ja");
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it("starts in the browser's language when nothing is stored, and stores nothing", () => {
    const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB", "ja"]);
    try {
      render(<App path="/" />);
      expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
      expect(document.documentElement.lang).toBe("en");
      expect(localStorage.getItem("chatpop.locale")).toBeNull();
    } finally {
      languages.mockRestore();
    }
  });
});

describe("App shell", () => {
  it("does not move focus on first render", () => {
    render(<App path="/" />);
    expect(document.activeElement).toBe(document.body);
  });

  it("switches screens, moves focus to the new heading and updates the title", async () => {
    render(<App path="/" />);
    await userEvent.click(getCta());
    await passTurnstile();

    await waitFor(() => expect(screen.queryByRole("button", { name: "はじめる" })).toBeNull());
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("誰かをさがしてるよ");
    expect(document.activeElement).toBe(heading);
    expect(document.title).toBe("誰かをさがしてるよ | chatpop");
    expect(FakeWebSocket.instances).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    await userEvent.click(screen.getByRole("button", { name: "ホームへ" }));
    expect(getCta()).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "chatpop" }));
    expect(document.title).toBe("chatpop");
  });

  it("rewrites unknown paths to / and shows the landing page", () => {
    window.history.replaceState(null, "", "/nope");
    render(<App path="/nope" />);
    expect(window.location.pathname).toBe("/");
    expect(getCta()).toBeTruthy();
  });

  it.each([
    ["/terms", "利用規約"],
    ["/privacy/", "プライバシーポリシー"],
    ["/contact", "お問い合わせ"],
  ])("renders the draft policy page at %s with its own title", (path, title) => {
    render(<App path={path} />);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    // Drafts until the operator resolves every placeholder (docs/legal-review.md).
    expect(screen.getByTestId("legal-draft-notice").textContent).toBe(DRAFT_NOTICE);
    // A visible link home at the top (the logo is not a link) and again at the bottom.
    expect(within(screen.getByRole("banner")).getByRole("link").textContent).toBe(
      "トップページへ戻る",
    );
    const home = screen.getAllByRole("link", { name: "トップページへ戻る" });
    expect(home.map((link) => link.getAttribute("href"))).toEqual(["/", "/"]);
    expect(document.title).toBe(`${title} | chatpop`);
  });

  it("restores the previous title when a page unmounts", () => {
    const { unmount } = render(<App path="/terms" />);
    unmount();
    expect(document.title).toBe("initial");
  });
});
