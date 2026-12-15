// The POP Passport screens (PASS-04): the Passport page, its settings, the share dialog, the new-stamp notice
// in the chat and the entry on the top page. States, dialogs, accessibility and the browser APIs used for
// sharing (stubbed); every display language renders.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/client/App";
import {
  clearLandingDraft,
  LANDING_DRAFT_KEY,
  readLandingDraft,
  saveLandingDraft,
} from "../../../src/client/features/landing/draft";
import { setBackupFetchForTests } from "../../../src/client/features/passport/backup";
import { PASSPORT_CHAT_COPY } from "../../../src/client/features/passport/chatCopy";
import { PASSPORT_COPY } from "../../../src/client/features/passport/copy";
import type { ShareEnvironment } from "../../../src/client/features/passport/ShareDialog";
import { STAMP_TOAST_MS, StampToast } from "../../../src/client/features/passport/StampToast";
import {
  addStamp,
  PASSPORT_STORAGE_KEY,
  readPassport,
  resetPassportForTests,
  setPassportNickname,
} from "../../../src/client/features/passport/store";
import { LOCALES, type Locale, LocaleProvider } from "../../../src/client/i18n/locale";
import { PassportPage } from "../../../src/client/pages/PassportPage";
import { PassportSettingsPage } from "../../../src/client/pages/PassportSettingsPage";
import { COUNTRY_CODES } from "../../../src/shared/geo";
import { expectNoAxeViolations } from "./axe";

const ja = PASSPORT_COPY.ja;
const stamp = (country: string) => `p1.${country}.1765000000000.${"A".repeat(43)}`;

function seed(
  countries: string[],
  { unseen = [] as string[], nickname = null as string | null } = {},
) {
  localStorage.setItem(
    PASSPORT_STORAGE_KEY,
    JSON.stringify({
      v: 2,
      collect: true,
      shareCountry: false,
      stamps: Object.fromEntries(countries.map((c) => [c, stamp(c)])),
      unseen,
      nickname,
      backup: { on: false, stampsPending: false, nicknamePending: false, lost: false },
    }),
  );
  resetPassportForTests();
}

function shareEnv(overrides: Partial<ShareEnvironment> = {}): ShareEnvironment {
  return {
    canShareFiles: () => false,
    share: vi.fn(async () => {}),
    copyText: vi.fn(async () => {}),
    download: vi.fn(),
    url: "https://chatpop.example/",
    ...overrides,
  };
}

const renderIn = (ui: React.ReactNode, locale: Locale = "ja") =>
  render(<LocaleProvider initial={locale}>{ui}</LocaleProvider>);

let requests: { method: string; path: string }[];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetPassportForTests();
  requests = [];
  setBackupFetchForTests(async (input, init) => {
    requests.push({ method: init?.method ?? "GET", path: String(input) });
    return Response.json({ error: "service_unavailable" }, { status: 503 });
  });
});

afterEach(() => {
  cleanup();
  setBackupFetchForTests(null);
  vi.useRealTimers();
});

describe("/passport", () => {
  it("explains Passport and shows both switches inline while nothing is collected", async () => {
    renderIn(<PassportPage shareEnvironment={shareEnv()} />);
    expect(screen.getByRole("heading", { level: 1, name: ja.defaultTitle })).toBeTruthy();
    expect(screen.getByText(ja.intro)).toBeTruthy();
    expect(screen.queryByRole("button", { name: ja.share })).toBeNull();
    const collect = screen.getByRole("switch", { name: ja.collect });
    expect(collect.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(collect);
    expect(readPassport().collect).toBe(true);
    expect(collect.getAttribute("aria-checked")).toBe("true");
    const share = screen.getByRole("switch", { name: ja.shareCountry });
    expect(share.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(ja.shareCountryHint)).toBeTruthy();
    // The locked tile opens the countries not collected yet, folded at first.
    const locked = screen.getByRole("button", {
      name: `${ja.remaining(COUNTRY_CODES.length)} ${ja.notCollected(COUNTRY_CODES.length)}`,
    });
    expect(locked.getAttribute("aria-expanded")).toBe("false");
    const missing = document.getElementById(locked.getAttribute("aria-controls") ?? "");
    expect(missing?.hidden).toBe(true);
    fireEvent.click(locked);
    expect(locked.getAttribute("aria-expanded")).toBe("true");
    expect(missing?.hidden).toBe(false);
    expect(within(missing as HTMLElement).getAllByRole("listitem")).toHaveLength(
      COUNTRY_CODES.length,
    );
    await expectNoAxeViolations();
  });

  it("lists the collected countries by name, marks the new ones once and offers sharing", async () => {
    seed(["JP", "FR", "BR"], { unseen: ["FR"], nickname: "Mika" });
    renderIn(<PassportPage shareEnvironment={shareEnv()} />);
    expect(
      screen.getByRole("heading", { level: 1, name: ja.titleWithNickname("Mika") }),
    ).toBeTruthy();
    const list = screen.getByRole("heading", { name: ja.collected })
      .nextElementSibling as HTMLElement;
    // Three country tiles, then the locked tile.
    const items = within(list)
      .getAllByRole("listitem")
      .slice(0, -1)
      .map((li) => li.textContent);
    expect(items).toHaveLength(3);
    expect(items.some((text) => text?.includes("フランス") && text.includes(ja.newLabel))).toBe(
      true,
    );
    expect(items.filter((text) => text?.includes(ja.newLabel))).toHaveLength(1);
    // Shown as new now: the store forgets it, so the next visit shows it as collected only.
    expect(readPassport().unseen).toEqual([]);
    expect(
      screen.getByRole("button", {
        name: `${ja.remaining(COUNTRY_CODES.length - 3)} ${ja.notCollected(COUNTRY_CODES.length - 3)}`,
      }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: ja.statusOff }).getAttribute("href")).toBe(
      "/passport/settings",
    );
    await expectNoAxeViolations();
  });

  it("does not render a nickname as markup", () => {
    seed(["JP"]);
    setPassportNickname("<b>x</b>");
    renderIn(<PassportPage shareEnvironment={shareEnv()} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      ja.titleWithNickname("<b>x</b>"),
    );
    expect(document.querySelector("h1 b")).toBeNull();
  });

  it("falls back to saving the image and copying the link without file sharing", async () => {
    seed(["JP", "KR"]);
    const env = shareEnv();
    renderIn(<PassportPage shareEnvironment={env} />);
    fireEvent.click(screen.getByRole("button", { name: ja.share }));
    const dialog = screen.getByRole("dialog", { name: ja.shareTitle });
    expect(within(dialog).getByRole("img", { name: ja.imageAlt(ja.defaultTitle, 2) })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: ja.shareButton })).toBeNull();
    expect(within(dialog).getByRole("button", { name: ja.saveImage })).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: ja.copyLink }));
    });
    expect(env.copyText).toHaveBeenCalledWith("https://chatpop.example/");
    expect(within(dialog).getByText(ja.linkCopied)).toBeTruthy();
    // Nothing is shared or saved without a press.
    expect(env.share).not.toHaveBeenCalled();
    expect(env.download).not.toHaveBeenCalled();
  });

  it("asks the backup only when it is on", () => {
    seed(["JP"]);
    renderIn(<PassportPage shareEnvironment={shareEnv()} />);
    expect(requests).toEqual([]);
  });

  it.each(LOCALES)("renders in %s", (locale) => {
    seed(["JP", "TH"], { unseen: ["TH"], nickname: "Mika" });
    renderIn(<PassportPage shareEnvironment={shareEnv()} />, locale);
    const copy = PASSPORT_COPY[locale];
    expect(
      screen.getByRole("heading", { level: 1, name: copy.titleWithNickname("Mika") }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: copy.backToTop }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: copy.settingsLink }).getAttribute("href")).toBe(
      "/passport/settings",
    );
  });
});

describe("/passport/settings", () => {
  it("saves the nickname on blur and refuses an invalid one", async () => {
    renderIn(<PassportSettingsPage siteKey={null} />);
    const field = screen.getByRole("textbox", { name: ja.nickname });
    fireEvent.change(field, { target: { value: "  Mika  " } });
    fireEvent.blur(field);
    expect(readPassport().nickname).toBe("Mika");
    expect(screen.getByText(ja.nicknameSaved)).toBeTruthy();
    fireEvent.change(field, { target: { value: "x".repeat(40) } });
    fireEvent.blur(field);
    expect(readPassport().nickname).toBe("Mika");
    expect(screen.getByText(ja.nicknameInvalid)).toBeTruthy();
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.blur(field);
    expect(readPassport().nickname).toBeNull();
    await expectNoAxeViolations();
  });

  it("shows the backup as off with enable and restore, and no server delete", () => {
    renderIn(<PassportSettingsPage siteKey={null} />);
    const backup = screen.getByRole("switch", { name: ja.backup });
    expect(backup.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(ja.backupOffText)).toBeTruthy();
    expect(screen.getByRole("button", { name: ja.restore })).toBeTruthy();
    expect(screen.queryByRole("button", { name: ja.deleteBackup })).toBeNull();
    expect(screen.getByRole("button", { name: ja.resetDevice })).toBeTruthy();
  });

  it("runs the human check before enabling and explains when it cannot start", () => {
    renderIn(<PassportSettingsPage siteKey={null} />);
    fireEvent.click(screen.getByRole("switch", { name: ja.backup }));
    const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent);
    expect(alerts.some((text) => text !== "")).toBe(true);
    expect(requests).toEqual([]);
  });

  it("checks the phrase's form before the human check", () => {
    renderIn(<PassportSettingsPage siteKey={null} />);
    fireEvent.click(screen.getByRole("button", { name: ja.restore }));
    const dialog = screen.getByRole("dialog", { name: ja.restoreTitle });
    fireEvent.change(within(dialog).getByRole("textbox", { name: ja.phraseLabel }), {
      target: { value: "too short" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: ja.restoreSubmit }));
    expect(within(dialog).getByText(ja.phraseFormat)).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it("resets this device only after its confirmation", async () => {
    seed(["JP"], { nickname: "Mika" });
    renderIn(<PassportSettingsPage siteKey={null} />);
    fireEvent.click(screen.getByRole("button", { name: ja.resetDevice }));
    const dialog = screen.getByRole("dialog", { name: ja.resetTitle });
    fireEvent.click(within(dialog).getByRole("button", { name: ja.cancel }));
    expect(Object.keys(readPassport().stamps)).toEqual(["JP"]);
    fireEvent.click(screen.getByRole("button", { name: ja.resetDevice }));
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole("dialog", { name: ja.resetTitle })).getByRole("button", {
          name: ja.resetConfirm,
        }),
      );
    });
    expect(readPassport().stamps).toEqual({});
    expect(readPassport().nickname).toBeNull();
    expect(localStorage.getItem(PASSPORT_STORAGE_KEY)).toBeNull();
    expect(screen.getByText(ja.resetDone)).toBeTruthy();
  });

  it("deletes the server backup after its own confirmation, keeping this device's stamps", async () => {
    seed(["JP"]);
    localStorage.setItem(
      PASSPORT_STORAGE_KEY,
      JSON.stringify({
        ...JSON.parse(localStorage.getItem(PASSPORT_STORAGE_KEY) ?? "{}"),
        backup: { on: true, stampsPending: false, nicknamePending: false, lost: false },
      }),
    );
    resetPassportForTests();
    setBackupFetchForTests(async (input, init) => {
      requests.push({ method: init?.method ?? "GET", path: String(input) });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return Response.json({ passport: { nickname: null, stamps: [] } });
    });
    renderIn(<PassportSettingsPage siteKey={null} />);
    await act(async () => {});
    expect(screen.getByText(ja.statusSynced)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: ja.deleteBackup }));
    const dialog = screen.getByRole("dialog", { name: ja.deleteTitle });
    expect(within(dialog).getByText(ja.deleteBody)).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: ja.deleteConfirm }));
    });
    expect(requests).toContainEqual({ method: "DELETE", path: "/api/passport" });
    expect(readPassport().backup.on).toBe(false);
    expect(Object.keys(readPassport().stamps)).toEqual(["JP"]);
    expect(screen.getByText(ja.deleted)).toBeTruthy();
  });

  it("explains a device that was signed out elsewhere", () => {
    seed(["JP"]);
    localStorage.setItem(
      PASSPORT_STORAGE_KEY,
      JSON.stringify({
        ...JSON.parse(localStorage.getItem(PASSPORT_STORAGE_KEY) ?? "{}"),
        backup: { on: false, stampsPending: false, nicknamePending: false, lost: true },
      }),
    );
    resetPassportForTests();
    renderIn(<PassportSettingsPage siteKey={null} />);
    expect(screen.getByText(ja.lostText)).toBeTruthy();
  });

  it.each(LOCALES)("renders in %s", (locale) => {
    renderIn(<PassportSettingsPage siteKey={null} />, locale);
    const copy = PASSPORT_COPY[locale];
    expect(screen.getByRole("heading", { level: 1, name: copy.settingsTitle })).toBeTruthy();
    expect(screen.getByRole("switch", { name: copy.collect })).toBeTruthy();
  });
});

describe("new-stamp notice", () => {
  it("announces a stamp collected while the chat is open, once, and leaves by itself", () => {
    vi.useFakeTimers();
    seed(["JP"], { unseen: ["JP"] });
    renderIn(<StampToast />);
    const status = screen.getByRole("status");
    // Already new before the chat opened: not announced again.
    expect(status.textContent).toBe("");
    act(() => {
      addStamp(stamp("FR"));
    });
    expect(status.textContent).toContain(PASSPORT_CHAT_COPY.ja.toast("フランス"));
    expect(status.querySelector("a, button")).toBeNull();
    expect(document.activeElement).toBe(document.body);
    act(() => {
      vi.advanceTimersByTime(STAMP_TOAST_MS);
    });
    expect(status.textContent).toBe("");
  });
});

describe("top page entry", () => {
  // The top page loads the online count; no network in these tests.
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("links to Passport with the collected count, under the start form", () => {
    seed(["JP", "FR"]);
    renderIn(<App path="/" />);
    const link = screen.getByRole("link", { name: /POP Passport/ });
    expect(link.getAttribute("href")).toBe("/passport");
    expect(link.textContent).toContain(PASSPORT_CHAT_COPY.ja.entryTagline);
    expect(link.textContent).toContain(PASSPORT_CHAT_COPY.ja.entryCount(2));
    expect(link.closest("main")).toBeTruthy();
    expect(link.closest("footer")).toBeNull();
  });

  it("keeps the profile form across a visit to Passport", () => {
    renderIn(<App path="/" />);
    fireEvent.change(screen.getByRole("textbox", { name: /ニックネーム/ }), {
      target: { value: "Ken" },
    });
    fireEvent.click(screen.getByRole("link", { name: /POP Passport/ }));
    expect(readLandingDraft()?.nickname).toBe("Ken");
    cleanup();
    renderIn(<App path="/" />);
    expect((screen.getByRole("textbox", { name: /ニックネーム/ }) as HTMLInputElement).value).toBe(
      "Ken",
    );
    // Read back once: gone from storage.
    expect(sessionStorage.getItem(LANDING_DRAFT_KEY)).toBeNull();
  });

  it("drops an invalid or empty draft", () => {
    sessionStorage.setItem(LANDING_DRAFT_KEY, JSON.stringify({ nickname: 1 }));
    expect(readLandingDraft()).toBeNull();
    saveLandingDraft({ nickname: "", ageGroup: "", region: "", subdivision: "" });
    expect(sessionStorage.getItem(LANDING_DRAFT_KEY)).toBeNull();
    clearLandingDraft();
  });

  it("routes /passport and /passport/settings (loaded on demand)", async () => {
    renderIn(<App path="/passport" />);
    expect(await screen.findByRole("heading", { level: 1, name: ja.defaultTitle })).toBeTruthy();
    cleanup();
    renderIn(<App path="/passport/settings/" />);
    expect(await screen.findByRole("heading", { level: 1, name: ja.settingsTitle })).toBeTruthy();
  });
});
