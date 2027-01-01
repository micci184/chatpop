import type { Page } from "@playwright/test";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { PROTOCOL_VERSION, WEBSOCKET_QUERY } from "../../src/shared/protocol/constants";
import { expect, grantSession, test, type User } from "./fixtures";

// Several pairs at once (I-23): concurrent starts are paired exactly once, messages stay inside their
// pair, and malformed or forged frames from another browser change nothing for anyone.

/** The partner markers (`<tag>-<name>`) a user received, in order. */
async function received(user: User, tag: string): Promise<string[]> {
  const texts = await user.conversation().locator("p").allTextContents();
  return texts
    .filter((text) => text.startsWith(`相手: ${tag}-`))
    .map((text) => text.slice("相手: ".length));
}

test("concurrent starts are paired exactly once and every pair only hears itself", async ({
  newUser,
}) => {
  const names = ["u1", "u2", "u3", "u4", "u5", "u6"];
  const users = await Promise.all(names.map((name) => newUser(name)));
  await Promise.all(users.map((user) => user.start()));
  await Promise.all(users.map((user) => user.expectInChat()));

  const tag = "e2e-concurrent-marker";
  await Promise.all(users.map((user) => user.send(`${tag}-${user.name}`)));
  // Each user hears exactly one other user...
  for (const user of users) {
    await expect.poll(async () => (await received(user, tag)).length).toBe(1);
  }
  const partnerOf = new Map<string, string>();
  for (const user of users) {
    const [marker] = await received(user, tag);
    partnerOf.set(user.name, (marker as string).slice(`${tag}-`.length));
  }
  // ...and the pairing is symmetric: three disjoint pairs, nobody with themselves.
  for (const [name, partner] of partnerOf) {
    expect(partner).not.toBe(name);
    expect(partnerOf.get(partner)).toBe(name);
  }

  // A second round per pair is the known round trip; afterwards still nothing from another pair.
  const byName = new Map(users.map((user) => [user.name, user]));
  await Promise.all(
    users.map(async (user) => {
      const partner = byName.get(partnerOf.get(user.name) as string) as User;
      const text = `e2e-sync-${user.name}`;
      await user.send(text);
      await expect(partner.partnerBubble(text)).toBeVisible();
    }),
  );
  for (const user of users) {
    expect(await received(user, tag)).toEqual([`${tag}-${partnerOf.get(user.name)}`]);
    expect(await received(user, "e2e-sync")).toEqual([`e2e-sync-${partnerOf.get(user.name)}`]);
  }
});

interface RawResult {
  readonly events: { type: string; code?: string; rejected?: string; fatal?: boolean }[];
  readonly closeCode: number | null;
}

/**
 * Open a WebSocket from `page` (its own session cookie) and send `frames` one at a time, each after the
 * previous answer; `"binary"` sends a binary frame. Stops at the first close (after a fatal error, the
 * server's own close code is reported; a normal end reports `null`).
 */
function rawSocket(page: Page, frames: readonly string[]): Promise<RawResult> {
  return page.evaluate(
    ({ toSend, query }) =>
      new Promise<RawResult>((resolve, reject) => {
        const events: RawResult["events"] = [];
        const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/ws${query}`);
        let next = 0;
        const sendNext = () => {
          const frame = toSend[next++];
          if (frame === undefined) {
            ws.close(1000, "done");
            return;
          }
          ws.send(frame === "binary" ? new Uint8Array([1, 2, 3]) : frame);
        };
        ws.onmessage = (event) => {
          const parsed = JSON.parse(event.data as string);
          events.push(parsed);
          // After a fatal error the server closes the socket; wait for its close code.
          if (!parsed.fatal) sendNext();
        };
        ws.onclose = (event) =>
          resolve({ events, closeCode: event.code === 1000 ? null : event.code });
        setTimeout(() => reject(new Error("raw socket timed out")), 10_000);
      }),
    { toSend: frames, query: WEBSOCKET_QUERY },
  );
}

test("malformed and forged frames are rejected without touching other pairs", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();

  // Another browser with its own session speaks raw protocol.
  const mallory = await newUser("mallory");
  await mallory.page.goto("/");
  await grantSession(mallory.page);
  const forged = "e2e-forged-text-must-never-arrive";
  const result = await rawSocket(mallory.page, [
    "binary",
    "this is not json",
    JSON.stringify({ v: PROTOCOL_VERSION, type: "chat.explode" }),
    JSON.stringify({ v: PROTOCOL_VERSION, type: "queue.cancel" }),
    // A guessed match id and a client-chosen destination field: never routed anywhere.
    JSON.stringify({
      v: PROTOCOL_VERSION,
      type: "chat.send",
      matchId: "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
      clientMsgId: "e2e-forged-client-msg",
      text: forged,
    }),
    JSON.stringify({
      v: PROTOCOL_VERSION,
      type: "chat.send",
      matchId: "6f1c1e4e-8f0e-4b8e-9a51-1f2d3c4b5a69",
      clientMsgId: "e2e-forged-client-msg-2",
      text: forged,
      to: "bob",
    }),
    JSON.stringify({ v: PROTOCOL_VERSION + 1, type: "queue.join" }),
  ]);
  expect(result.events.map((event) => [event.type, event.code ?? null])).toEqual([
    ["session.ready", null],
    ["error", "invalid_frame"],
    ["error", "invalid_frame"],
    ["error", "unknown_event"],
    ["error", "invalid_state"],
    ["error", "stale_match"],
    ["error", "invalid_event"],
    ["error", "unsupported_version"],
  ]);
  expect(result.events.at(-1)?.fatal).toBe(true);
  expect(result.closeCode).toBe(4000);

  // The pair is untouched: it still chats (known round trip), and the forged text arrived nowhere.
  const fromA = "e2e-after-forgery-from-alice";
  await a.send(fromA);
  await expect(b.partnerBubble(fromA)).toBeVisible();
  const fromB = "e2e-after-forgery-from-bob";
  await b.send(fromB);
  await expect(a.partnerBubble(fromB)).toBeVisible();
  for (const user of [a, b]) {
    expect((await user.conversation().textContent()) ?? "").not.toContain(forged);
  }
});
