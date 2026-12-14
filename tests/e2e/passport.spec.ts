import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { PASSPORT_STORAGE_KEY } from "../../src/client/features/passport/store";
import { expect, test, type User } from "./fixtures";

// POP Passport stamps between two real browsers (PASS-02). The connection country comes from the local
// server's `request.cf` placeholder (`US`, the E2E server disables the real lookup: playwright.config.ts),
// never from anything a client sends. There is no Passport screen yet (PASS-04): the settings are put in
// the device storage directly, as the settings screen will.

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
