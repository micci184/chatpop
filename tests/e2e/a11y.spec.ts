import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { ENDED_COPY } from "../../src/client/features/ended/endedView";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { PASSPORT_COPY } from "../../src/client/features/passport/copy";
import { PASSPORT_STORAGE_KEY } from "../../src/client/features/passport/store";
import { LOCALES } from "../../src/client/i18n/locale";
import { COUNTRY_CODES } from "../../src/shared/geo";
import { expect, tabKey, test } from "./fixtures";

// Accessibility in a real browser (#74, WCAG 2.2 AA as the target). The component tests run axe in
// happy-dom, which cannot compute colors or layout; here every screen is checked in Chromium, including
// color contrast, 320 px reflow, 200% text, visible focus and reduced motion. A pass here is evidence,
// not a compliance claim: screen readers and real devices are checked by hand (docs/accessibility.md).

const AXE_SOURCE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

interface AxeViolation {
  id: string;
  impact: string | null;
  nodes: { target: string[] }[];
}

/** Run axe on the page as it is now; fails with the rule ids and the first targets of each. */
async function audit(page: Page, label: string): Promise<void> {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE_SOURCE });
  const violations = await page.evaluate(async (tags) => {
    // biome-ignore lint/suspicious/noExplicitAny: axe is injected at runtime, without types here.
    const result = await (window as any).axe.run(document, {
      runOnly: { type: "tag", values: tags },
    });
    return result.violations as AxeViolation[];
  }, WCAG_TAGS);
  const summary = violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.nodes
        .map((n) => n.target.join(" "))
        .slice(0, 3)
        .join(", ")}`,
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

/** No horizontal scrolling at the current viewport (WCAG 1.4.10 at 320 px, 1.4.4 at 200% text). */
async function expectNoHorizontalScroll(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `horizontal overflow on ${label}`).toBeLessThanOrEqual(0);
}

/** Text-only zoom: every size is in rem, so doubling the root font size is 200% text. */
async function setTextScale(page: Page, percent: number): Promise<void> {
  await page.evaluate((p) => {
    document.documentElement.style.fontSize = `${p}%`;
  }, percent);
}

/** Tab through the page and check each focused element shows an outline of at least 2 px. */
async function expectVisibleFocus(page: Page, label: string, steps: number): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press(tabKey(page));
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      // A transparent control laid over its visible box (the display-language select) has its ring
      // drawn on that box, its parent.
      const own = getComputedStyle(el);
      const style =
        own.opacity === "0" && el.parentElement ? getComputedStyle(el.parentElement) : own;
      return {
        name: `${el.tagName.toLowerCase()} ${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 20) ?? ""}`,
        outline: style.outlineStyle !== "none" ? Number.parseFloat(style.outlineWidth) : 0,
        inFrame: el.tagName === "IFRAME",
      };
    });
    if (!focus || focus.inFrame) continue;
    seen.push(focus.name);
    expect(focus.outline, `focus outline on ${focus.name} (${label})`).toBeGreaterThanOrEqual(2);
  }
  expect(seen.length, `focusable elements reached on ${label}`).toBeGreaterThan(0);
}

const WIDTHS = [320, 390, 768, 1440] as const;

test("landing, legal and error screens pass axe, reflow and visible focus", async ({ page }) => {
  // About 20 s locally (axe on every width and view, the first test against a cold `vite dev`); the 30 s
  // default timed out on a slow CI runner.
  test.setTimeout(90_000);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "はじめる" })).toBeVisible();
    await audit(page, `landing ${width}px`);
    await expectNoHorizontalScroll(page, `landing ${width}px`);
    // The searchable country field (UI-09) with its list open, filtered, and with no match.
    const country = page.getByRole("combobox", { name: "国・地域" });
    await country.click();
    await expect(page.getByRole("listbox", { name: "国・地域" })).toBeVisible();
    await audit(page, `landing country list ${width}px`);
    await expectNoHorizontalScroll(page, `landing country list ${width}px`);
    await country.fill("kor");
    await audit(page, `landing country search ${width}px`);
    await country.fill("zzz");
    await audit(page, `landing country no match ${width}px`);
    await country.press("Escape");
    await country.press("Escape");

    // Every shipped display language (I18N-02, I18N-03) passes axe and reflows.
    // The switch opens its list downwards, inside the viewport, at every width.
    const languageSwitch = page.getByRole("navigation").first().getByRole("button").first();
    for (const [locale, name, start] of [
      ["en", "English", "Start"],
      ["ko", "한국어", "시작하기"],
      ["zh-Hans", "简体中文", "开始"],
      ["zh-Hant", "繁體中文", "開始"],
      ["es", "Español", "Empezar"],
      ["fr", "Français", "Commencer"],
      ["th", "ไทย", "เริ่ม"],
    ] as const) {
      await languageSwitch.click();
      const entry = page.getByRole("button", { name, exact: true });
      await expect(entry).toBeInViewport({ ratio: 1 });
      const [trigger, option] = [await languageSwitch.boundingBox(), await entry.boundingBox()];
      expect(option?.y ?? 0).toBeGreaterThan(trigger?.y ?? 0);
      if (locale === "en") await audit(page, `landing language list ${width}px`);
      await entry.click();
      await expect(page.getByRole("button", { name: start })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await audit(page, `landing ${locale} ${width}px`);
      await expectNoHorizontalScroll(page, `landing ${locale} ${width}px`);
    }
    await languageSwitch.click();
    await page.getByRole("button", { name: "日本語", exact: true }).click();

    for (const path of ["/terms", "/privacy", "/contact"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await audit(page, `${path} ${width}px`);
      await expectNoHorizontalScroll(page, `${path} ${width}px`);
    }
  }

  // Error screens through the dev-only preview (the dev server serves it; production builds drop it).
  for (const kind of ["connection", "busy", "outdated", "session"]) {
    for (const width of [320, 1440] as const) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/?gallery=error&kind=${kind}&controls=0&wait=60000`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await audit(page, `error ${kind} ${width}px`);
      await expectNoHorizontalScroll(page, `error ${kind} ${width}px`);
    }
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await setTextScale(page, 200);
  await expectNoHorizontalScroll(page, "landing at 200% text");
  await setTextScale(page, 100);
  await expectVisibleFocus(page, "landing", 12);
});

test("waiting, chat, dialogs and ended screens pass axe and reflow", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");

  await a.page.setViewportSize({ width: 320, height: 640 });
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await audit(a.page, "waiting 320px");
  await expectNoHorizontalScroll(a.page, "waiting 320px");

  await b.start();
  await a.expectInChat();
  await b.expectInChat();
  const long = "とても長いメッセージ".repeat(12);
  await a.send("こんにちは");
  await b.send(long);
  await expect(a.partnerBubble(long)).toBeVisible();

  for (const width of WIDTHS) {
    await a.page.setViewportSize({ width, height: 700 });
    await audit(a.page, `chat ${width}px`);
    await expectNoHorizontalScroll(a.page, `chat ${width}px`);
  }

  await a.page.setViewportSize({ width: 1280, height: 800 });
  await setTextScale(a.page, 200);
  await expectNoHorizontalScroll(a.page, "chat at 200% text");
  await setTextScale(a.page, 100);

  await a.page.setViewportSize({ width: 390, height: 760 });
  await a.page.getByRole("button", { name: "メニュー" }).click();
  await audit(a.page, "chat menu");
  await a.page.getByRole("button", { name: "通報する" }).click();
  await expect(a.page.getByRole("dialog")).toBeVisible();
  await audit(a.page, "report dialog");
  await a.page.keyboard.press("Escape");
  await expect(a.page.getByRole("dialog")).toBeHidden();

  await a.leave();
  await a.expectEnded(ENDED_COPY.left.title);
  await b.expectEnded(ENDED_COPY.partner_left.title);
  for (const width of [320, 1440] as const) {
    await a.page.setViewportSize({ width, height: 700 });
    await audit(a.page, `ended ${width}px`);
    await expectNoHorizontalScroll(a.page, `ended ${width}px`);
  }
  await expectVisibleFocus(a.page, "ended", 6);
});

test("reduced motion stops the waiting animation", async ({ newUser }) => {
  const a = await newUser("solo");
  await a.page.emulateMedia({ reducedMotion: "reduce" });
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  const running = await a.page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running")
      .map((animation) => {
        const timing = animation.effect?.getComputedTiming();
        return Number(timing?.duration ?? 0);
      })
      .filter((duration) => duration > 10),
  );
  expect(running, "animations longer than 10 ms under reduced motion").toEqual([]);
});

// POP Passport (PASS-04): both pages and their dialogs in every display language, at 320 px and on a
// desktop, by keyboard. The collection is put in the device storage as the chat would leave it.
test("POP Passport pages and dialogs pass axe, reflow and keyboard checks in every language", async ({
  page,
}) => {
  test.setTimeout(120_000); // 8 languages × 2 widths × 4 views
  const tag = "A".repeat(43);
  const countries = ["JP", "FR", "BR", "TH", "US", "GB", "AU", "MX"];
  const passport = {
    v: 2,
    collect: true,
    shareCountry: false,
    stamps: Object.fromEntries(countries.map((c) => [c, `p1.${c}.1765000000000.${tag}`])),
    unseen: ["AU"],
    nickname: "Mika",
    backup: { on: false, stampsPending: false, nicknamePending: false, lost: false },
  };
  await page.goto("/terms"); // any page of this origin, to reach its storage
  for (const locale of LOCALES) {
    const copy = PASSPORT_COPY[locale];
    await page.evaluate(
      ([key, value, lang]) => {
        localStorage.setItem(key, value);
        localStorage.setItem("chatpop.locale", lang);
      },
      [PASSPORT_STORAGE_KEY, JSON.stringify(passport), locale] as const,
    );
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/passport");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(
        page.getByRole("heading", { level: 1, name: copy.titleWithNickname("Mika") }),
      ).toBeVisible();
      // The locked tile opens the countries not collected yet.
      await page
        .getByRole("button", { name: copy.notCollected(COUNTRY_CODES.length - countries.length) })
        .click();
      await audit(page, `/passport ${locale} ${width}px`);
      await expectNoHorizontalScroll(page, `/passport ${locale} ${width}px`);

      // Opened by keyboard, so focus has an opener to return to (WebKit does not focus a clicked button).
      await page.getByRole("button", { name: copy.share }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog", { name: copy.shareTitle })).toBeVisible();
      await audit(page, `share dialog ${locale} ${width}px`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.getByRole("button", { name: copy.share })).toBeFocused();

      await page.goto("/passport/settings");
      await expect(page.getByRole("heading", { level: 1, name: copy.settingsTitle })).toBeVisible();
      await audit(page, `/passport/settings ${locale} ${width}px`);
      await expectNoHorizontalScroll(page, `/passport/settings ${locale} ${width}px`);
      for (const [open, title] of [
        [copy.restore, copy.restoreTitle],
        [copy.resetDevice, copy.resetTitle],
      ] as const) {
        await page.getByRole("button", { name: open }).click();
        await expect(page.getByRole("dialog", { name: title })).toBeVisible();
        await audit(page, `${title} ${locale} ${width}px`);
        await expectNoHorizontalScroll(page, `${title} ${locale} ${width}px`);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toBeHidden();
      }
    }
  }

  // Keyboard: every control is reached with a visible focus ring, and the switches toggle with Space.
  // The pages load on demand: wait for them before pressing Tab.
  await page.goto("/passport/settings");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectVisibleFocus(page, "/passport/settings", 8);
  const collect = page.getByRole("switch").first();
  await collect.focus();
  const before = await collect.getAttribute("aria-checked");
  await page.keyboard.press("Space");
  await expect(collect).not.toHaveAttribute("aria-checked", before ?? "");
  await page.goto("/passport");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectVisibleFocus(page, "/passport", 4);
  await page.evaluate(() => localStorage.clear());
});
