import { TOPIC_IDEAS } from "../../src/client/features/icebreakers/ideas";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { expect, test } from "./fixtures";

// ICEBREAK-01: a topic idea goes into the composer and out only as the user's own message.
test("open, shuffle, use and send a topic idea as a normal message", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();

  const page = a.page;
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const trigger = page.getByRole("button", { name: "話題のヒント" });
  await trigger.click();
  const card = page.getByRole("group", { name: "話題のヒント" });
  await expect(card).toBeVisible();
  const idea = card.locator("[data-topic-idea]");
  const first = (await idea.textContent()) ?? "";
  expect(TOPIC_IDEAS.ja).toContain(first);

  await card.getByRole("button", { name: "別のヒント" }).click();
  await expect(idea).not.toHaveText(first);
  const chosen = (await idea.textContent()) ?? "";

  await card.getByRole("button", { name: "使う" }).click();
  await expect(card).toBeHidden();
  const composer = page.getByRole("textbox", { name: "メッセージ" });
  await expect(composer).toHaveValue(chosen);
  await expect(composer).toBeFocused();
  // Nothing went out yet: the partner has no message, and the feature made no request.
  await expect(b.page.getByText(chosen)).toHaveCount(0);
  expect(requests).toEqual([]);

  await page.getByRole("button", { name: "送信" }).click();
  await expect(b.partnerBubble(chosen)).toBeVisible();
  await expect(trigger).toBeVisible();
});

test("Escape closes the card and keeps the composer empty", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();

  const trigger = a.page.getByRole("button", { name: "話題のヒント" });
  await trigger.focus();
  await a.page.keyboard.press("Enter");
  const card = a.page.getByRole("group", { name: "話題のヒント" });
  await expect(card).toBeVisible();
  await a.page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  const composer = a.page.getByRole("textbox", { name: "メッセージ" });
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("");
});
