import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { TRANSLATION_COPY } from "../../src/client/features/translation/copy";
import { API_PATHS } from "../../src/shared/protocol";
import { expect, test, type User } from "./fixtures";

// TRANS-02: translation of received messages between two browsers, against `vite dev`. Workers AI is never
// called: the local Worker has no `AI` binding (it answers 503), and the tests that show a translation answer
// `POST /api/translate` with a stub in the receiver's browser. Chrome's on-device APIs are removed so every
// run takes the same path. The sample sentences are made up.

const ja = TRANSLATION_COPY.ja;
const SAMPLE = "Hello there, how are you doing today?";

/** No on-device translator or detector: the server path, the same in every Chromium build. */
async function withoutOnDeviceTranslation(user: User): Promise<void> {
  await user.context.addInitScript(() => {
    for (const name of ["Translator", "LanguageDetector"]) {
      try {
        delete (window as unknown as Record<string, unknown>)[name];
      } catch {
        // Not configurable: leave it; the app only uses it when a pair is already available.
      }
    }
  });
}

/** Turn the switches on through the top page's Translation dialog, as a person would. */
async function setTranslation(user: User, change: { allow?: boolean; receive?: boolean }) {
  await user.page.goto("/");
  await user.page.getByRole("button", { name: new RegExp(`^${ja.title}`) }).click();
  const dialog = user.page.getByRole("dialog", { name: ja.title });
  if (change.allow) await dialog.getByRole("switch", { name: ja.allowLabel }).click();
  if (change.receive) await dialog.getByRole("switch", { name: ja.receiveLabel }).click();
  await dialog.getByRole("button", { name: ja.close }).click();
  await expect(dialog).toBeHidden();
}

async function pair(a: User, b: User): Promise<void> {
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
}

test("with both consents, a received message shows its translation, marked, with the original a tap away", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await withoutOnDeviceTranslation(b);
  const requests: unknown[] = [];
  await b.page.route(`**${API_PATHS.translate}`, async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({ translation: "やあ、今日は元気？" }),
    });
  });
  await setTranslation(a, { allow: true });
  await setTranslation(b, { receive: true });
  await pair(a, b);

  await a.send(SAMPLE);
  await expect(b.partnerBubble("やあ、今日は元気？")).toBeVisible();
  await expect(b.conversation().getByText(ja.marker)).toBeVisible();
  expect(requests).toEqual([{ text: SAMPLE, source: "en", target: "ja" }]);

  await b.conversation().getByRole("button", { name: ja.showOriginal }).click();
  await expect(b.partnerBubble(SAMPLE)).toBeVisible();
  // The same button now offers the translation back (WebKit does not focus a clicked button, so focus is not checked).
  await expect(b.conversation().getByRole("button", { name: ja.showTranslation })).toBeVisible();

  // A message already in the reader's language is left alone: no request, no note.
  await a.send("こんにちは、元気だよ");
  await expect(b.partnerBubble("こんにちは、元気だよ")).toBeVisible();
  expect(requests).toHaveLength(1);
  // The sender's own view never changes.
  await expect(a.ownBubble(SAMPLE)).toBeVisible();
  await expect(a.conversation().getByText(ja.marker)).toHaveCount(0);
});

test("without the Workers AI binding the reader keeps the original, with a quiet note", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await withoutOnDeviceTranslation(b);
  const statuses: number[] = [];
  b.page.on("response", (response) => {
    if (new URL(response.url()).pathname === API_PATHS.translate) statuses.push(response.status());
  });
  await setTranslation(a, { allow: true });
  await setTranslation(b, { receive: true });
  await pair(a, b);

  await a.send(SAMPLE);
  await expect(b.partnerBubble(SAMPLE)).toBeVisible();
  await expect(b.conversation().getByText(ja.failed)).toBeVisible();
  expect(statuses).toEqual([503]);
  await expect(b.page.getByRole("alert")).toHaveCount(0);
});

test("without the sender's consent nothing is translated, and the menu says why", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await withoutOnDeviceTranslation(b);
  let requests = 0;
  await b.page.route(`**${API_PATHS.translate}`, (route) => {
    requests += 1;
    return route.abort();
  });
  await setTranslation(b, { receive: true });
  await pair(a, b);

  await a.send(SAMPLE);
  await expect(b.partnerBubble(SAMPLE)).toBeVisible();
  await expect(b.conversation().getByText(ja.marker)).toHaveCount(0);
  expect(requests).toBe(0);

  await b.page.getByRole("button", { name: "メニュー" }).click();
  const toggle = b.page.getByRole("switch", { name: ja.menuReceive });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(toggle).toHaveAccessibleDescription(ja.partnerNotAllowed);
});
