import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INSTALL_COPY } from "../../../src/client/features/install/copy";
import { InstallHint } from "../../../src/client/features/install/InstallHint";
import {
  type BeforeInstallPromptEvent,
  INSTALL_DISMISSED_KEY,
  isIosSafari,
  resetInstallForTests,
} from "../../../src/client/features/install/installPrompt";
import { LOCALES, LocaleProvider } from "../../../src/client/i18n/locale";
import { expectNoAxeViolations } from "./axe";

const ja = INSTALL_COPY.ja;
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function promptEvent(outcome: "accepted" | "dismissed" = "accepted") {
  return Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome }),
  }) as unknown as BeforeInstallPromptEvent & { prompt: ReturnType<typeof vi.fn> };
}

function standalone(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: matches && query.includes("standalone"), media: query })),
  );
}

const renderHint = () =>
  render(
    <LocaleProvider initial="ja">
      <main>
        <h1>chatpop</h1>
        <InstallHint />
      </main>
    </LocaleProvider>,
  );

beforeEach(() => {
  document.title = "chatpop";
  localStorage.clear();
  standalone(false);
  resetInstallForTests();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("install guidance (PWA-01)", () => {
  it("shows nothing in a browser that offers neither a prompt nor the iOS steps", () => {
    const { container } = renderHint();
    expect(container.querySelector("main")?.childElementCount).toBe(1);
  });

  it("offers the browser's install dialog when Chromium fires beforeinstallprompt", async () => {
    renderHint();
    const event = promptEvent("accepted");
    act(() => window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByText(ja.title)).toBeTruthy();
    await expectNoAxeViolations();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ja.install }));
    });
    expect(event.prompt).toHaveBeenCalledTimes(1);
    // Installed: the guidance goes away.
    expect(screen.queryByText(ja.title)).toBeNull();
  });

  it("goes away once the app is installed from the browser's own menu", () => {
    renderHint();
    act(() => window.dispatchEvent(promptEvent()));
    act(() => window.dispatchEvent(new Event("appinstalled")));
    expect(screen.queryByText(ja.title)).toBeNull();
  });

  it("can be dismissed for good with a named button", () => {
    resetInstallForTests(promptEvent());
    renderHint();
    fireEvent.click(screen.getByRole("button", { name: ja.dismiss }));
    expect(screen.queryByText(ja.title)).toBeNull();
    expect(localStorage.getItem(INSTALL_DISMISSED_KEY)).toBe("dismissed");
    cleanup();
    resetInstallForTests(promptEvent());
    renderHint();
    expect(screen.queryByText(ja.title)).toBeNull();
  });

  it("is never shown when already running installed", () => {
    standalone(true);
    resetInstallForTests(promptEvent());
    renderHint();
    expect(screen.queryByText(ja.title)).toBeNull();
  });

  it("explains Share → Add to Home Screen on iPhone Safari, without a button", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE_SAFARI);
    renderHint();
    expect(screen.getByText(ja.iosShare)).toBeTruthy();
    expect(screen.queryByRole("button", { name: ja.install })).toBeNull();
    expect(screen.getByRole("button", { name: ja.dismiss })).toBeTruthy();
    await expectNoAxeViolations();
  });

  it("tells iPhone Safari apart from other iOS browsers and in-app browsers", () => {
    expect(isIosSafari(IPHONE_SAFARI, 5)).toBe(true);
    expect(isIosSafari(IPHONE_SAFARI.replace("Version/18.0", "CriOS/131.0"), 5)).toBe(false);
    expect(isIosSafari(`${IPHONE_SAFARI} Instagram 300.0`, 5)).toBe(false);
    const ipad =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    expect(isIosSafari(ipad, 5)).toBe(true);
    // The same string on a Mac without touch is desktop Safari.
    expect(isIosSafari(ipad, 0)).toBe(false);
  });

  it("has every string in every display language", () => {
    for (const locale of LOCALES) {
      for (const value of Object.values(INSTALL_COPY[locale])) expect(value).not.toBe("");
    }
  });
});
