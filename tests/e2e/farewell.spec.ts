import { FAREWELL_COPY } from "../../src/client/features/chat/farewell";
import { ENDED_COPY } from "../../src/client/features/ended/endedView";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { expect, test, type User } from "./fixtures";

// FAREWELL-01: leaving with a canned goodbye between two browsers, against `vite dev` and the real Coordinator.

const ja = FAREWELL_COPY.ja;

async function pair(a: User, b: User): Promise<void> {
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
}

async function openLeaveDialog(user: User) {
  await user.page.getByRole("button", { name: "メニュー" }).click();
  await user.page.getByRole("button", { name: "会話を終了する" }).click();
  return user.page.getByRole("dialog", { name: "会話を終了しますか？" });
}

test("saying goodbye sends it before the chat ends, and the partner reads it on the end screen", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);

  const dialog = await openLeaveDialog(a);
  await expect(dialog.getByRole("button", { name: ja.cancel })).toBeFocused();
  await dialog.getByRole("button", { name: ja.leaveWithGoodbye }).click();

  await a.expectEnded(ENDED_COPY.left.title);
  await b.expectEnded(ENDED_COPY.partner_left.title);
  const quote = b.page.getByRole("figure", { name: "相手の最後のメッセージ" });
  await expect(quote).toContainText(ja.farewell);
  // The side that left sees no quote of its own.
  await expect(a.page.getByRole("figure")).toHaveCount(0);
});

test("keep chatting changes nothing, and leaving quietly sends no message", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);

  let dialog = await openLeaveDialog(a);
  await dialog.getByRole("button", { name: ja.cancel }).click();
  await expect(dialog).toBeHidden();
  await a.send("still-here-k3p");
  await expect(b.partnerBubble("still-here-k3p")).toBeVisible();

  dialog = await openLeaveDialog(a);
  await dialog.getByRole("button", { name: ja.leaveQuietly }).click();
  await b.expectEnded(ENDED_COPY.partner_left.title);
  await expect(b.page.getByRole("figure")).toHaveCount(0);
});
