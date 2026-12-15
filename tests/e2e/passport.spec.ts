import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { PASSPORT_CHAT_COPY } from "../../src/client/features/passport/chatCopy";
import { PASSPORT_COPY } from "../../src/client/features/passport/copy";
import { PASSPORT_STORAGE_KEY } from "../../src/client/features/passport/store";
import { expect, test, type User } from "./fixtures";

// POP Passport stamps between two real browsers (PASS-02). The connection country comes from the local
// server's `request.cf` placeholder (`US`, the E2E server disables the real lookup: playwright.config.ts),
// never from anything a client sends. The first test puts the settings in the device storage directly; the
// last one turns them on through the Passport screens (PASS-04).

async function withPassport(user: User, settings: { collect: boolean; shareCountry: boolean }) {
  await user.context.addInitScript(
    ([key, value]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    },
    [PASSPORT_STORAGE_KEY, JSON.stringify({ v: 1, ...settings, stamps: {}, unseen: [] })] as const,
  );
}

async function stored(user: User): Promise<{ stamps: Record<string, string>; unseen: string[] }> {
  return user.page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "null"),
    PASSPORT_STORAGE_KEY,
  );
}

test("the collecting side stores the sharing partner's stamp once both have sent", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await withPassport(a, { collect: true, shareCountry: false });
  await withPassport(b, { collect: false, shareCountry: true });

  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();

  await a.send("passport-from-alice");
  await expect(b.partnerBubble("passport-from-alice")).toBeVisible();
  expect((await stored(a)).stamps).toEqual({});

  await b.send("passport-from-bob");
  await expect(a.partnerBubble("passport-from-bob")).toBeVisible();
  await expect.poll(async () => Object.keys((await stored(a)).stamps)).toEqual(["US"]);
  expect((await stored(a)).unseen).toEqual(["US"]);
  expect((await stored(a)).stamps.US).toMatch(/^p1\.US\.[0-9]+\.[A-Za-z0-9_-]{43}$/);
  // The side that does not collect stores nothing.
  expect((await stored(b)).stamps).toEqual({});
});

test("switches on /passport, a new-stamp notice in the chat, and the stamp on the Passport page", async ({
  newUser,
}) => {
  const copy = PASSPORT_COPY.ja;
  const a = await newUser("alice");
  const b = await newUser("bob");
  for (const [user, name] of [
    [a, copy.collect],
    [b, copy.shareCountry],
  ] as const) {
    await user.page.goto("/");
    await user.page.getByRole("link", { name: /POP Passport/ }).click();
    await expect(user.heading()).toHaveText(copy.defaultTitle);
    await user.page.getByRole("switch", { name }).click();
    await expect(user.page.getByRole("switch", { name })).toHaveAttribute("aria-checked", "true");
  }

  await a.start();
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
  await a.send("hello-from-alice");
  await b.send("hello-from-bob");
  await expect(a.partnerBubble("hello-from-bob")).toBeVisible();

  // The notice: not a link, focus stays where it was, and it leaves by itself.
  const notice = a.page
    .getByRole("status")
    .filter({ hasText: PASSPORT_CHAT_COPY.ja.toast("アメリカ合衆国") });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("link")).toHaveCount(0);
  await expect(notice.locator(":focus")).toHaveCount(0);
  await expect(a.page.getByText(PASSPORT_CHAT_COPY.ja.toast("アメリカ合衆国"))).toHaveCount(0, {
    timeout: 10_000,
  });
  await expect(
    b.page.getByRole("status").filter({ hasText: PASSPORT_CHAT_COPY.ja.toastLabel }),
  ).toHaveCount(0);

  await a.leave();
  await a.page.goto("/");
  const entry = a.page.getByRole("link", { name: /POP Passport/ });
  await expect(entry).toContainText(PASSPORT_CHAT_COPY.ja.entryCount(1));
  await entry.click();
  // One country tile, then the locked tile.
  const collected = a.page.getByRole("heading", { name: copy.collected }).locator("xpath=..");
  await expect(collected.getByRole("listitem")).toHaveCount(2);
  await expect(collected.getByRole("listitem").first()).toHaveText(/アメリカ合衆国/);
  await expect(collected.getByRole("listitem").first()).toContainText(copy.newLabel.trim());
});
