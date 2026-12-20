import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { ENDED_COPY } from "../../src/client/features/ended/endedView";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { THEME_STORAGE_KEY } from "../../src/client/features/theme/preference";
import { THEME } from "../../src/config/theme";
import { expect, test, type User } from "./fixtures";

// THEME-01: device themes in a real browser — applied before the first paint, kept across reloads, switched
// mid-chat without losing anything, and axe-clean (color contrast included) on the main screens of each.

const AXE_SOURCE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function audit(page: Page, label: string): Promise<void> {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE_SOURCE });
  const violations = await page.evaluate(async (tags) => {
    // biome-ignore lint/suspicious/noExplicitAny: axe is injected at runtime, without types here.
    const result = await (window as any).axe.run(document, {
      runOnly: { type: "tag", values: tags },
    });
    return (result.violations as { id: string; nodes: { target: string[] }[] }[]).map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 3)
          .join(", ")}`,
    );
  }, WCAG_TAGS);
  expect(violations, `axe violations on ${label}`).toEqual([]);
}

/** Store a choice before the page loads, and record `data-theme` at the moment <body> appears. */
async function preset(page: Page, stored: string | null): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      if (value !== null) localStorage.setItem(key, value);
      new MutationObserver((_records, observer) => {
        if (!document.body) return;
        (window as unknown as { __themeAtBody: string | null }).__themeAtBody =
          document.documentElement.getAttribute("data-theme");
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    },
    { key: THEME_STORAGE_KEY, value: stored },
  );
}

const themeAtBody = (page: Page) =>
  page.evaluate(() => (window as unknown as { __themeAtBody: string | null }).__themeAtBody);

async function pair(a: User, b: User): Promise<void> {
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
}

for (const { id } of THEME.themes) {
  test(`theme ${id}: applied before the first paint, axe-clean on the main screens`, async ({
    newUser,
  }) => {
    const a = await newUser("alice");
    const b = await newUser("bob");
    const stored = JSON.stringify({ v: 1, theme: id });
    await preset(a.page, stored);
    await preset(b.page, stored);
    const want = id === THEME.themes[0].id ? null : id;

    await a.page.goto("/");
    expect(await themeAtBody(a.page)).toBe(want);
    if (want === null) await expect(a.page.locator("html")).not.toHaveAttribute("data-theme");
    else await expect(a.page.locator("html")).toHaveAttribute("data-theme", want);
    await audit(a.page, `${id} top`);

    await pair(a, b);
    await a.send("hello-theme");
    await expect(b.partnerBubble("hello-theme")).toBeVisible();
    await audit(b.page, `${id} chat`);

    await a.leave();
    await b.expectEnded(ENDED_COPY.partner_left.title);
    await audit(b.page, `${id} end screen`);

    await b.page.goto("/passport");
    await expect(b.page.getByRole("heading", { level: 1 })).toBeVisible();
    await audit(b.page, `${id} passport`);
  });
}

test("a corrupt stored theme falls back to Acid Green", async ({ page }) => {
  await preset(page, '{"v":1,"theme":"neon"}');
  await page.goto("/");
  expect(await themeAtBody(page)).toBeNull();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
});

test("switching mid-chat keeps the conversation, the draft and the connection; the choice survives a reload", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await a.send("before-switch");
  await a.composer.fill("draft-q4z");

  await a.page.getByRole("button", { name: "メニュー" }).click();
  await a.page.getByRole("button", { name: "テーマ" }).click();
  const dialog = a.page.getByRole("dialog", { name: "テーマ" });
  await dialog.getByRole("radio", { name: "ダーク", exact: true }).check();
  await expect(a.page.locator("html")).toHaveAttribute("data-theme", "dark");
  const themeColor = a.page.locator('meta[name="theme-color"]');
  await expect(themeColor).toHaveAttribute("content", /#15180F/i);
  await dialog.getByRole("button", { name: "閉じる" }).click();

  await expect(a.composer).toHaveValue("draft-q4z");
  await expect(a.ownBubble("before-switch")).toBeVisible();
  await b.send("after-switch");
  await expect(a.partnerBubble("after-switch")).toBeVisible();

  await a.page.reload();
  await expect(a.page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(a.page.getByRole("img", { name: "chatpop" })).toHaveAttribute(
    "src",
    "/assets/logo-dark.svg",
  );
});
