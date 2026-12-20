import { INSTALL_COPY } from "../../src/client/features/install/copy";
import { BRANDING } from "../../src/config/branding";
import { expect, test } from "./fixtures";

// PWA-01: the manifest is linked and parseable, Chromium finds the app installable without a Service
// Worker, and the install guidance appears only where it applies. Installing on real Android and iOS
// devices is checked by hand (listed as unverified in the PR).

const ja = INSTALL_COPY.ja;

/** Fires a stand-in `beforeinstallprompt` (headless Chromium does not fire the real one). */
async function firePrompt(page: import("@playwright/test").Page): Promise<void> {
  await page.evaluate(() => {
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    window.dispatchEvent(event);
  });
}

test("the manifest is linked, parseable and installable without a Service Worker", async ({
  newUser,
  browserName,
}) => {
  const { page, context } = await newUser("pwa");
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBe("/manifest.webmanifest");
  const manifest = await page.evaluate(async (path) => (await fetch(path)).json(), href ?? "");
  expect(manifest).toMatchObject({
    name: BRANDING.name,
    start_url: "/",
    display: "standalone",
  });
  expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null)).toBeNull();

  test.skip(
    browserName !== "chromium",
    "installability is reported over the Chrome DevTools Protocol",
  );
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = (await cdp.send("Page.getInstallabilityErrors")) as {
    installabilityErrors: { errorId: string }[];
  };
  expect(installabilityErrors.map((e) => e.errorId)).toEqual([]);
});

test("the install guidance shows with a prompt and never in the installed app", async ({
  newUser,
}) => {
  const browser = await newUser("browser");
  await browser.page.goto("/");
  await expect(browser.page.getByRole("heading", { level: 1 })).toBeVisible();
  await firePrompt(browser.page);
  await expect(browser.page.getByRole("button", { name: ja.install })).toBeVisible();
  // Never in front of the start action: the guidance comes after it in the page.
  const start = await browser.page.getByRole("button", { name: "はじめる" }).boundingBox();
  const install = await browser.page.getByRole("button", { name: ja.install }).boundingBox();
  expect(install?.y ?? 0).toBeGreaterThan((start?.y ?? 0) + (start?.height ?? 0));

  const installed = await newUser("installed");
  await installed.page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query.includes("display-mode: standalone")
        ? ({ ...real(query), matches: true, media: query } as MediaQueryList)
        : real(query);
  });
  await installed.page.goto("/");
  await expect(installed.page.getByRole("heading", { level: 1 })).toBeVisible();
  await firePrompt(installed.page);
  await expect(installed.page.getByText(ja.title)).toHaveCount(0);
});
