import { ENDED_ACTIONS, ENDED_COPY } from "../../src/client/features/ended/endedView";
import { ERROR_COPY, WAITING_COPY } from "../../src/client/features/matching/copy";
import {
  BLOCK_COPY,
  REPORT_COPY,
  REPORT_REASON_LABELS,
} from "../../src/client/features/safety/copy";
import { LIMITS } from "../../src/config/limits";
import { WEBSOCKET_QUERY } from "../../src/shared/protocol/constants";
import { choose, expect, tabKey, test, type User } from "./fixtures";

// Main flows between independent browsers (I-23): match, plain-text chat, every user-visible way a
// chat ends, block / report, takeover by another tab. Each user is its own browser context, i.e. its
// own anonymous session. Strings checked for absence are distinctive, never short ids.

/** Start `a`, wait until it is in the queue, then start `b`; both end up in the same chat. */
async function pair(a: User, b: User): Promise<void> {
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
}

/**
 * Prove two users are partners: each one's marker reaches the other. Doubles as the known round trip
 * before "nothing else arrived" checks: the server handles one frame at a time and each socket delivers
 * in order, so anything it sent these users earlier has arrived by then.
 */
async function exchange(a: User, b: User, tag: string): Promise<void> {
  const fromA = `${tag}-from-${a.name}`;
  const fromB = `${tag}-from-${b.name}`;
  await a.send(fromA);
  await expect(b.partnerBubble(fromA)).toBeVisible();
  await b.send(fromB);
  await expect(a.partnerBubble(fromB)).toBeVisible();
}

test("two independent browsers match, chat in plain text and end the chat", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);

  // Markup is shown as text and never interpreted (protocol §3).
  const markup = `<img src=x onerror="window.__e2eInjected=1"><b>e2e-markup-literal</b>`;
  await a.send(markup);
  await expect(b.partnerBubble(markup)).toBeVisible();
  expect(await b.conversation().locator("img, b").count()).toBe(0);
  expect(await b.page.evaluate(() => "__e2eInjected" in window)).toBe(false);
  await exchange(a, b, "plain");

  await a.leave();
  await a.expectEnded(ENDED_COPY.left.title);
  await b.expectEnded(ENDED_COPY.partner_left.title);
});

test("a country and its subdivision reach the partner, named in the partner's language", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await a.page.goto("/");
  await a.page.getByLabel("ニックネーム").fill("みかん");
  await choose(a.page, "国・地域", "日本", "日本");
  await expect(a.page.getByRole("combobox", { name: "都道府県" })).toBeEnabled();
  await choose(a.page, "都道府県", "沖縄", "沖縄県");
  await a.page.getByRole("button", { name: "はじめる" }).click();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
  await expect(b.heading()).toHaveText("みかん");
  await expect(b.page.getByText("沖縄県")).toBeVisible();
  // The flag is named by the country and comes from this site, as a file (the CSP allows 'self' only).
  const flag = b.page.getByRole("img", { name: "日本" });
  await expect(flag).toBeVisible();
  const src = await flag.evaluate((img: HTMLImageElement) => ({
    url: img.currentSrc,
    width: img.naturalWidth,
  }));
  expect(new URL(src.url).origin).toBe(new URL(b.page.url()).origin);
  expect(src.width).toBeGreaterThan(0);
  // Long names still fit on a narrow screen: the line truncates instead of pushing Next and ⋯ off.
  await b.page.setViewportSize({ width: 320, height: 640 });
  await expect(b.page.getByRole("button", { name: "メニュー" })).toBeInViewport();
  await expect(b.page.getByRole("button", { name: "次の相手をさがす" })).toBeInViewport();
  expect(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  );
  // One row even at 320 px: the partner on the left, Next and ⋯ on the right of the same row.
  const box = async (name: string) =>
    (await b.page.getByRole("button", { name }).boundingBox()) ?? {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };
  const partner = (await b.heading().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  for (const name of ["次の相手をさがす", "メニュー"]) {
    const button = await box(name);
    expect(button.x).toBeGreaterThan(partner.x + partner.width - 1);
    expect(button.y).toBeLessThan(partner.y + partner.height);
  }
});

test("Next ends the chat for both and the Next side finds a new partner, by keyboard", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  const c = await newUser("carol");
  await pair(a, b);
  await exchange(a, b, "before-next");

  // Keyboard path (UI-08): the first Tab stop on the chat screen is Next; Enter, no confirmation.
  await a.composer.click();
  await a.page.keyboard.press(tabKey(a.page, { back: true }));
  const next = a.page.getByRole("button", { name: "次の相手をさがす" });
  for (let i = 0; i < 10 && !(await next.evaluate((el) => el === document.activeElement)); i++) {
    await a.page.keyboard.press(tabKey(a.page, { back: true }));
  }
  await expect(next).toBeFocused();
  await a.page.keyboard.press("Enter");
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await expect(a.heading()).toBeFocused();
  await b.expectEnded(ENDED_COPY.partner_left.title);

  // b stays on its end screen; a searches again after the cooldown and meets c, not b.
  await c.start();
  await a.expectInChat();
  await c.expectInChat();
  await exchange(a, c, "after-next");
  await b.expectEnded(ENDED_COPY.partner_left.title);
});

test("a partner closing the browser ends the chat for the other side", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await exchange(a, b, "before-close");

  await b.context.close();
  await a.expectEnded(ENDED_COPY.partner_disconnected.title);
});

test("report and block from the chat; the blocked pair is never matched again", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await exchange(a, b, "before-block");

  await a.openMenuItem("通報する");
  const report = a.page.getByRole("dialog", { name: REPORT_COPY.title });
  await report.getByRole("radio", { name: REPORT_REASON_LABELS.harassment }).check();
  await report.getByRole("button", { name: REPORT_COPY.submit }).click();
  await a.page.getByRole("button", { name: "メニュー" }).click();
  await expect(a.page.getByRole("button", { name: "通報済み" })).toBeVisible();
  await a.page.keyboard.press("Escape");

  await a.openMenuItem("この相手をブロック");
  await a.page
    .getByRole("dialog", { name: BLOCK_COPY.title })
    .getByRole("button", { name: BLOCK_COPY.confirm })
    .click();
  await a.expectEnded(ENDED_COPY.blocked.title);
  // The blocked side sees an ordinary end.
  await b.expectEnded(ENDED_COPY.partner_left.title);

  // Both search again (after the requeue cooldown): they wait instead of meeting again.
  await a.page.getByRole("button", { name: ENDED_ACTIONS.searchAgain }).click();
  await b.page.getByRole("button", { name: ENDED_ACTIONS.searchAgain }).click();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await expect(b.heading()).toHaveText(WAITING_COPY.title);

  // A third user meets exactly one of them; the other keeps waiting.
  const c = await newUser("carol");
  await c.start();
  await c.expectInChat();
  await expect
    .poll(async () => [await a.composer.isVisible(), await b.composer.isVisible()].sort())
    .toEqual([false, true]);
  const partner = (await a.composer.isVisible()) ? a : b;
  const waiting = partner === a ? b : a;
  await exchange(c, partner, "after-block");
  await expect(waiting.heading()).toHaveText(WAITING_COPY.title);
});

test("opening chatpop in another tab of the same browser takes the session over", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);

  // Same browser (same cookie, same session), second tab connects: the newest connection wins.
  const tab = await a.context.newPage();
  await tab.goto("/");
  const ready = await tab.evaluate(
    (query) =>
      new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/ws${query}`);
        ws.onmessage = (event) => resolve(JSON.parse(event.data as string).type as string);
        ws.onclose = (event) => reject(new Error(`closed ${event.code}`));
      }),
    WEBSOCKET_QUERY,
  );
  expect(ready).toBe("session.ready");
  await expect(a.heading()).toHaveText(ERROR_COPY.replaced.title);
});

test("users whose browsers are in Korean and Traditional Chinese chat in their own languages", async ({
  newUser,
}) => {
  const a = await newUser("minji", { locale: "ko-KR" });
  const b = await newUser("weiting", { locale: "zh-TW" });

  // The first visit follows the browser's language (I18N-01), with every shipped locale (I18N-02).
  await a.page.goto("/");
  await expect(a.page.locator("html")).toHaveAttribute("lang", "ko");
  await a.page.getByLabel("닉네임").fill("민지");
  await choose(a.page, "국가·지역", "한국", "대한민국");
  await expect(a.page.getByRole("combobox", { name: "시·도" })).toBeEnabled();
  await choose(a.page, "시·도", "서울", "서울특별시");
  await a.page.getByRole("button", { name: "시작하기" }).click();
  await expect(a.heading()).toHaveText("누군가를 찾고 있어요");

  await b.page.goto("/");
  await expect(b.page.locator("html")).toHaveAttribute("lang", "zh-Hant");
  await b.page.getByRole("button", { name: "開始" }).click();

  const aComposer = a.page.getByRole("textbox", { name: "메시지" });
  const bComposer = b.page.getByRole("textbox", { name: "訊息" });
  // Different display languages: each first waits for someone with its own language, for up to
  // `matchLocalePreferenceMs` (MATCH-01), so this match takes about that long.
  await expect(aComposer).toBeVisible({ timeout: LIMITS.matchLocalePreferenceMs + 5_000 });
  await expect(bComposer).toBeVisible();
  // b reads a's profile in Traditional Chinese: the flag named 南韓 / 韓國 and Seoul as 首爾.
  await expect(b.heading()).toHaveText("민지");
  await expect(b.page.getByText("首爾")).toBeVisible();
  await expect(a.heading()).toHaveText("익명의 상대");

  await aComposer.fill("안녕하세요");
  await a.page.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(
    b.page.getByRole("region", { name: "聊天內容" }).locator("p", { hasText: "안녕하세요" }),
  ).toBeVisible();

  await b.page.getByRole("button", { name: "下一位：尋找新的聊天對象" }).click();
  await expect(b.heading()).toHaveText("正在尋找聊天對象…");
  await expect(a.heading()).toHaveText("상대가 대화를 종료했습니다");
});
