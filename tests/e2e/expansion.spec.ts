import { ENDED_COPY } from "../../src/client/features/ended/endedView";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import {
  BLOCK_COPY,
  REPORT_COPY,
  REPORT_REASON_LABELS,
  SAFETY_STATUS_COPY,
} from "../../src/client/features/safety/copy";
import { LIMITS } from "../../src/config/limits";
import { choose, expect, test, type User } from "./fixtures";

// QA-01 (#106): the extended chat experience across features, in two independent browsers. Each feature
// has its own spec (chat, reactions, region-combobox, online, isolation, a11y); these cases cross them.

async function pair(a: User, b: User): Promise<void> {
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
}

test("an empty profile chats as an anonymous partner, with Next, the menu and no time limit", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await a.page.goto("/");
  // No conversation-language field (MATCH-01): only nickname, age group, country and subdivision.
  await expect(a.page.getByLabel("会話言語")).toHaveCount(0);
  await pair(a, b);
  for (const user of [a, b]) {
    const header = user.page.locator("header");
    await expect(user.heading()).toHaveText("匿名の相手");
    await expect(header.locator("img")).toHaveCount(0);
    await expect(header.getByRole("button", { name: "次の相手をさがす" })).toBeVisible();
    await expect(header.getByRole("button", { name: "メニュー" })).toBeVisible();
    // Timed chat is on hold: no countdown, clock or remaining time anywhere in the chat.
    await expect(user.page.locator("time")).toHaveCount(0);
    await expect(header).not.toContainText(/\d{1,2}:\d{2}|残り/);
  }
  await a.send("hello");
  await expect(b.partnerBubble("hello")).toBeVisible();
});

test("the profile survives a language switch, and Simplified Chinese meets English", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob", { locale: "en-US" });
  await a.page.goto("/");
  await choose(a.page, "国・地域", "日本", "日本");
  await expect(a.page.getByRole("combobox", { name: "都道府県" })).toBeEnabled();
  await choose(a.page, "都道府県", "東京", "東京都");
  await a.page.getByRole("button", { name: "日本語 (表示言語)" }).click();
  await a.page.getByRole("button", { name: "简体中文" }).click();
  await expect(a.page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  await expect(a.page.getByRole("combobox", { name: "国家/地区" })).toHaveValue("日本");
  await expect(a.page.getByRole("combobox", { name: "都道府县" })).toHaveValue("东京都");
  await a.page.getByRole("button", { name: "开始" }).click();

  await b.page.goto("/");
  await b.page.getByRole("button", { name: "Start" }).click();
  // Different display languages wait for their own first (MATCH-01), then meet.
  const timeout = LIMITS.matchLocalePreferenceMs + 5_000;
  await expect(a.page.getByRole("textbox", { name: "消息" })).toBeVisible({ timeout });
  await expect(b.page.getByRole("textbox", { name: "Message" })).toBeVisible();
  // b reads a's place in English, with the flag named by the country.
  await expect(b.page.getByRole("img", { name: "Japan" })).toBeVisible();
  await expect(b.page.locator("header")).toContainText("Tokyo");
  await a.page.getByRole("textbox", { name: "消息" }).fill("你好");
  await a.page.getByRole("button", { name: "发送", exact: true }).click();
  await expect(
    b.page.getByRole("region", { name: "Conversation" }).getByText("你好"),
  ).toBeVisible();
});

test("after the partner leaves, the end screen reports and blocks them", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await a.send("bye");
  await expect(b.partnerBubble("bye")).toBeVisible();
  await a.leave();
  await b.expectEnded(ENDED_COPY.partner_left.title);

  await b.page.getByRole("button", { name: "通報", exact: true }).click();
  const report = b.page.getByRole("dialog", { name: REPORT_COPY.title });
  await report.getByRole("radio", { name: REPORT_REASON_LABELS.spam }).check();
  await report.getByRole("button", { name: REPORT_COPY.submit }).click();
  await expect(b.page.getByText(SAFETY_STATUS_COPY.reportDone)).toBeVisible();

  await b.page.getByRole("button", { name: "ブロック", exact: true }).click();
  await b.page
    .getByRole("dialog", { name: BLOCK_COPY.title })
    .getByRole("button", { name: BLOCK_COPY.confirm })
    .click();
  await expect(b.page.getByText(SAFETY_STATUS_COPY.blockDone)).toBeVisible();
  // a was told nothing about either.
  await expect(a.page.getByText(SAFETY_STATUS_COPY.reportDone)).toHaveCount(0);
  await a.expectEnded(ENDED_COPY.left.title);
});
