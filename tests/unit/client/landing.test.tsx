import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/client/App";
import { LandingPage } from "../../../src/client/pages/LandingPage";
import { BRANDING } from "../../../src/config/branding";

afterEach(cleanup);

function getCta() {
  return screen.getByRole("button", { name: "はじめる" }) as HTMLButtonElement;
}

function getConsent() {
  return screen.getByRole("checkbox", { name: /同意します/ }) as HTMLInputElement;
}

describe("LandingPage", () => {
  it("renders the logo, the fixed copy and the usage notice", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "chatpop" })).toBeTruthy();
    expect(screen.getByText("No names. Just vibes.")).toBeTruthy();
    expect(screen.getByText("知らない誰かと、気ままにおしゃべり。")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "はじめる前に" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
  });

  it("keeps the CTA disabled until the user consents", async () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);
    const cta = getCta();
    expect(cta.disabled).toBe(true);
    expect(cta.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("はじめるには、同意のチェックが必要です。")).toBeTruthy();

    await userEvent.click(cta);
    expect(onStart).not.toHaveBeenCalled();

    await userEvent.click(getConsent());
    expect(cta.disabled).toBe(false);
    expect(screen.queryByText("はじめるには、同意のチェックが必要です。")).toBeNull();
    await userEvent.click(cta);
    expect(onStart).toHaveBeenCalledTimes(1);

    // Withdrawing consent disables the CTA again.
    await userEvent.click(getConsent());
    expect(cta.disabled).toBe(true);
  });

  it("links to Terms, Privacy and the OSS repository", () => {
    render(<LandingPage onStart={() => {}} />);
    expect(screen.getByRole("link", { name: "利用規約" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "プライバシーポリシー" }).getAttribute("href")).toBe(
      "/privacy",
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
    expect(onStart).toHaveBeenCalledTimes(1);

    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "利用規約" }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "プライバシーポリシー" }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: /ソースコード/ }));
  });

  it("uses brand tokens only (no hex colors)", () => {
    const { container } = render(<LandingPage onStart={() => {}} />);
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

describe("App shell", () => {
  it("renders the landing page by default and moves to the next screen on start", async () => {
    render(<App path="/" />);
    await userEvent.click(getConsent());
    await userEvent.click(getCta());
    expect(screen.queryByRole("button", { name: "はじめる" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "トップへ戻る" }));
    expect(getCta()).toBeTruthy();
  });

  it.each([
    ["/terms", "利用規約"],
    ["/privacy/", "プライバシーポリシー"],
  ])("renders a marked placeholder at %s", (path, title) => {
    render(<App path={path} />);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(screen.getByText(/準備中/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "トップへ戻る" }).getAttribute("href")).toBe("/");
  });
});
