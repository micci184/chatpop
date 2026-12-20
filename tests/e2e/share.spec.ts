import { SHARE_COPY } from "../../src/client/features/share/copy";
import { BRANDING } from "../../src/config/branding";
import { expect, test } from "./fixtures";

// SHARE-01: the share sheet from the top page, against `vite dev`. The X link is only checked, never
// followed (the fixtures block every request to anything but the local server).

const ja = SHARE_COPY.ja;

test("the top page shares only the service URL, below the start action", async ({ newUser }) => {
  const { page } = await newUser("share");
  await page.goto("/");
  const entry = page.getByRole("button", { name: new RegExp(ja.entry(BRANDING.name)) });
  const start = await page.getByRole("button", { name: "はじめる" }).boundingBox();
  const entryBox = await entry.boundingBox();
  expect(entryBox?.y ?? 0).toBeGreaterThan((start?.y ?? 0) + (start?.height ?? 0));

  // Opened from the keyboard: WebKit, like Safari, does not focus a button it clicks, so only a focused entry
  // can show that closing the sheet returns focus to it.
  await entry.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: ja.title(BRANDING.name) });
  await expect(dialog).toBeVisible();
  const origin = new URL(page.url()).origin;
  await expect(dialog.getByText(`${origin}/`, { exact: true })).toBeVisible();

  const x = dialog.getByRole("link", { name: new RegExp(ja.postOnX) });
  await expect(x).toHaveAttribute("target", "_blank");
  await expect(x).toHaveAttribute("rel", "noopener noreferrer");
  const intent = new URL((await x.getAttribute("href")) ?? "");
  expect(`${intent.origin}${intent.pathname}`).toBe("https://x.com/intent/post");
  expect(intent.searchParams.get("url")).toBe(`${origin}/`);
  expect(intent.searchParams.get("text")).toContain(BRANDING.name);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(entry).toBeFocused();
});

test("the head's title, description and preview tags agree", async ({ newUser }) => {
  const { page } = await newUser("head");
  await page.goto("/");
  const content = (selector: string) => page.locator(selector).getAttribute("content");
  await expect(page).toHaveTitle(BRANDING.name);
  const description = await content('meta[name="description"]');
  expect(description).toBe(BRANDING.description);
  expect(await content('meta[property="og:title"]')).toBe(BRANDING.name);
  expect(await content('meta[name="twitter:title"]')).toBe(BRANDING.name);
  expect(await content('meta[property="og:description"]')).toBe(description);
  expect(await content('meta[name="twitter:description"]')).toBe(description);
  expect(await content('meta[property="og:image"]')).toBe(BRANDING.ogImage);
  expect(await content('meta[name="twitter:card"]')).toBe("summary_large_image");
});
