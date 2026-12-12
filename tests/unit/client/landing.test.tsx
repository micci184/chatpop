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
import { FakeWebSocket } from "./fake-socket";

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
        new Response(JSON.stringify({ v: 1, sessionExpiresAt: Date.now() + 1 }), { status: 201 }),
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

function getConsent() {
  return screen.getByRole("checkbox", { name: /同意します/ }) as HTMLInputElement;
}

describe("LandingPage", () => {
  it("renders the logo heading, the fixed copy and every usage notice", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "chatpop" })).toBeTruthy();
    expect(screen.getByText(BRANDING.taglineJa)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: LANDING_COPY.noticeTitle })).toBeTruthy();
    const notice = screen.getByRole("region", { name: LANDING_COPY.noticeTitle });
    const items = within(notice)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(items).toEqual([...LANDING_COPY.notices]);
  });

  it("marks the English tagline as English for assistive tech", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(screen.getByText("No names. Just vibes.").getAttribute("lang")).toBe("en");
  });

  it("hides the decorative bubble motif from assistive tech", () => {
    const { container } = render(<LandingPage onStart={() => {}} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("focusable")).toBe("false");
  });

  it("sets the document title", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(document.title).toBe("chatpop");
  });

  it("keeps the CTA disabled until the user consents, with a text explanation", async () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);
    const cta = getCta();
    const hint = screen.getByText(LANDING_COPY.consentRequiredHint);
    expect(cta.disabled).toBe(true);
    expect(cta.getAttribute("aria-describedby")).toBe(hint.id);
    expect(getConsent().getAttribute("aria-describedby")).toBe(hint.id);

    await userEvent.click(cta);
    expect(onStart).not.toHaveBeenCalled();

    await userEvent.click(getConsent());
    expect(cta.disabled).toBe(false);
    expect(screen.queryByText(LANDING_COPY.consentRequiredHint)).toBeNull();
    expect(getConsent().hasAttribute("aria-describedby")).toBe(false);
    await userEvent.click(cta);
    await passTurnstile();
    expect(onStart).toHaveBeenCalledTimes(1);

    // Withdrawing consent disables the CTA again.
    await userEvent.click(getConsent());
    expect(cta.disabled).toBe(true);
  });

  it("links to Terms, Privacy, Contact and the OSS repository", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(screen.getByRole("link", { name: "利用規約" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "プライバシーポリシー" }).getAttribute("href")).toBe(
      "/privacy",
    );
    expect(screen.getByRole("link", { name: "お問い合わせ" }).getAttribute("href")).toBe(
      "/contact",
    );
    const repo = screen.getByRole("link", { name: /ソースコード/ });
    expect(repo.getAttribute("href")).toBe(BRANDING.repositoryUrl);
    expect(repo.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("can be completed with the keyboard alone", async () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);

    // The disabled CTA is skipped: Tab goes from the checkbox straight to the footer links.
    await userEvent.tab();
    expect(document.activeElement).toBe(getConsent());
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "利用規約" }));

    await userEvent.tab({ shift: true });
    await userEvent.keyboard(" ");
    expect(getConsent().checked).toBe(true);
    await userEvent.tab();
    expect(document.activeElement).toBe(getCta());
    await userEvent.keyboard("{Enter}");
    // Focus stays on the CTA while the check runs.
    expect(document.activeElement).toBe(getCta());
    expect(getCta().getAttribute("aria-disabled")).toBe("true");
    await passTurnstile();
    expect(onStart).toHaveBeenCalledTimes(1);

    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "利用規約" }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "プライバシーポリシー" }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "お問い合わせ" }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: /ソースコード/ }));
  });
});

describe("App shell", () => {
  it("does not move focus on first render", () => {
    render(<App path="/" />);
    expect(document.activeElement).toBe(document.body);
  });

  it("switches screens, moves focus to the new heading and updates the title", async () => {
    render(<App path="/" />);
    await userEvent.click(getConsent());
    await userEvent.click(getCta());
    await passTurnstile();

    await waitFor(() => expect(screen.queryByRole("button", { name: "はじめる" })).toBeNull());
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("話し相手をさがしています");
    expect(document.activeElement).toBe(heading);
    expect(document.title).toBe("話し相手をさがしています | chatpop");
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
    expect(screen.getByRole("banner").querySelector("a")?.getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "トップへ戻る" }).getAttribute("href")).toBe("/");
    expect(document.title).toBe(`${title} | chatpop`);
  });

  it("restores the previous title when a page unmounts", () => {
    const { unmount } = render(<App path="/terms" />);
    unmount();
    expect(document.title).toBe("initial");
  });
});
