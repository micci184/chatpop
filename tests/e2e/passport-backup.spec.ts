import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { PASSPORT_STORAGE_KEY } from "../../src/client/features/passport/store";
import { PASSPORT_COOKIE_NAME, serializePassportCookie } from "../../src/server/passport/cookie";
import { E2E_BASE_URL } from "./env";
import { expect, test, type User } from "./fixtures";

// The POP Passport backup between real browsers (PASS-03): a stamp won in a chat is uploaded by itself,
// and another browser signed in to the same backup pulls it. Turning a backup on and restoring it need a
// Turnstile check the Worker sends to Cloudflare, and the E2E run makes no outside request, so the backup
// and its two signed-in devices are put in the local D1 directly, as those requests would (they are
// covered against the real routes in tests/integration/workerd/passport-backup.test.ts).

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const token = () => randomBytes(32).toString("base64url");

/** A backup holding `JP`, with two signed-in devices; returns their sync tokens. */
function seedBackup(): [string, string] {
  const id = randomBytes(16).toString("hex");
  const [a, b] = [token(), token()];
  const now = Date.now();
  const expires = now + 24 * 60 * 60_000;
  const sql = [
    `INSERT INTO passports (id, display_name, country_codes, recovery_hash, created_at, updated_at, last_active_at)
     VALUES ('${id}', NULL, '["JP"]', '${sha256(token())}', ${now}, ${now}, ${now});`,
    `INSERT INTO passport_sessions VALUES ('${sha256(a)}', '${id}', ${now}, ${expires});`,
    `INSERT INTO passport_sessions VALUES ('${sha256(b)}', '${id}', ${now}, ${expires});`,
  ].join("\n");
  execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "PASSPORT_DB", "--local", "--command", sql],
    {
      stdio: "ignore",
    },
  );
  return [a, b];
}

async function signedIn(
  user: User,
  syncToken: string,
  settings: { collect: boolean; shareCountry: boolean },
) {
  // Stored the way the server stores it: a `Set-Cookie` header (Chromium). Playwright's WebKit refuses a
  // `Secure` cookie from a header on http://localhost (tests/e2e/fixtures.ts), so there it is added directly.
  if (user.context.browser()?.browserType().name() === "webkit") {
    await user.context.addCookies([
      {
        name: PASSPORT_COOKIE_NAME,
        value: syncToken,
        url: `${E2E_BASE_URL}/`,
        secure: true,
        httpOnly: true,
        sameSite: "Strict",
        expires: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
      },
    ]);
  } else {
    const seed = `${E2E_BASE_URL}/api/health?seed-passport-cookie`;
    await user.context.route(seed, (route) =>
      route.fulfill({
        status: 204,
        headers: { "Set-Cookie": serializePassportCookie(syncToken) },
      }),
    );
    await user.page.goto(`${E2E_BASE_URL}/`);
    await user.page.evaluate((url) => fetch(url).then(() => undefined), seed);
    await user.context.unroute(seed);
  }
  const value = JSON.stringify({
    v: 2,
    ...settings,
    stamps: {},
    unseen: [],
    nickname: null,
    backup: { on: true, stampsPending: false, nicknamePending: false, lost: false },
  });
  await user.context.addInitScript(
    ([key, stored]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, stored);
    },
    [PASSPORT_STORAGE_KEY, value] as const,
  );
}

async function stored(user: User): Promise<{
  stamps: Record<string, string>;
  backup: { on: boolean; stampsPending: boolean };
}> {
  return user.page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "null"),
    PASSPORT_STORAGE_KEY,
  );
}

test("a stamp won in a chat is backed up by itself and reaches the other signed-in browser", async ({
  newUser,
}) => {
  const [first, second] = seedBackup();
  const a = await newUser("alice");
  const b = await newUser("bob");
  const other = await newUser("alice-tablet");
  await signedIn(a, first, { collect: true, shareCountry: false });
  await b.context.addInitScript((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({ v: 1, collect: false, shareCountry: true, stamps: {}, unseen: [] }),
    );
  }, PASSPORT_STORAGE_KEY);
  await signedIn(other, second, { collect: true, shareCountry: false });

  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
  await a.send("backup-from-alice");
  await b.send("backup-from-bob");
  await expect(a.partnerBubble("backup-from-bob")).toBeVisible();

  // The new stamp is uploaded without any action, and the backup's JP comes back with the answer.
  await expect.poll(async () => Object.keys((await stored(a)).stamps).sort()).toEqual(["JP", "US"]);
  await expect.poll(async () => (await stored(a)).backup.stampsPending).toBe(false);

  // The other browser pulls (as the Passport screen does when it opens) and gets both.
  await other.page.goto("/");
  const pulled = await other.page.evaluate(async () => {
    // The module as the dev server serves it to the app (no UI calls it before PASS-04).
    const path = "/src/client/features/passport/backup.ts";
    const backup: { pullPassport: () => Promise<unknown> } = await import(/* @vite-ignore */ path);
    return backup.pullPassport();
  });
  expect(pulled).toEqual({ ok: true });
  expect(Object.keys((await stored(other)).stamps).sort()).toEqual(["JP", "US"]);
  expect((await stored(other)).stamps.US).toMatch(/^p1\.US\.[0-9]+\.[A-Za-z0-9_-]{43}$/);
});
