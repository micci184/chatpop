import type { Page } from "@playwright/test";
import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { LIMITS } from "../../src/config/limits";
import { expect, test, type User } from "./fixtures";

// POP Reactions end to end (REACT-04, docs/pop-reactions-plan.md §13): two independent browsers, the real
// server limits (no test seams), the real overlay. Counts of drawn reactions come from a MutationObserver
// installed in each page, so a reaction drawn and removed between two polls is still counted.

const KINDS = [
  ["good", "Good"],
  ["heart", "Heart"],
  ["laugh", "Laugh"],
  ["celebrate", "Celebrate"],
  ["pop", "POP"],
] as const;

async function pair(a: User, b: User): Promise<void> {
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();
}

const button = (user: User, name: string, label = (n: string) => `${n}を送る`) =>
  user.page.getByRole("button", { name: label(name) });

/** Click once the client's own limit allows it (the button is `aria-disabled` while it waits). */
async function react(user: User, name: string, label?: (n: string) => string): Promise<void> {
  const target = button(user, name, label);
  await expect(target).not.toHaveAttribute("aria-disabled", "true", {
    timeout: LIMITS.reactionRate.windowMs + 2_000,
  });
  await target.click();
}

const drawn = (user: User, kind?: string) =>
  user.page.locator(kind ? `[data-reaction="${kind}"]` : "[data-reaction]");

interface Tally {
  /** Nodes ever added, per kind. */
  added: Record<string, number>;
  /** Most nodes on screen at once (all kinds), and per kind. */
  max: number;
  maxPerKind: Record<string, number>;
}

/** Count every reaction node the page draws from now on. */
async function track(page: Page): Promise<void> {
  await page.evaluate(() => {
    const tally = {
      added: {} as Record<string, number>,
      max: 0,
      maxPerKind: {} as Record<string, number>,
    };
    (window as unknown as { __reactions: typeof tally }).__reactions = tally;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && node.dataset.reaction) {
            const kind = node.dataset.reaction;
            tally.added[kind] = (tally.added[kind] ?? 0) + 1;
          }
        }
      }
      const nodes = [...document.querySelectorAll<HTMLElement>("[data-reaction]")];
      tally.max = Math.max(tally.max, nodes.length);
      const perKind: Record<string, number> = {};
      for (const node of nodes) {
        const kind = node.dataset.reaction ?? "";
        perKind[kind] = (perKind[kind] ?? 0) + 1;
      }
      for (const [kind, count] of Object.entries(perKind)) {
        tally.maxPerKind[kind] = Math.max(tally.maxPerKind[kind] ?? 0, count);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

const tally = (page: Page): Promise<Tally> =>
  page.evaluate(() => (window as unknown as { __reactions: Tally }).__reactions);

const total = (t: Tally) => Object.values(t.added).reduce((sum, n) => sum + n, 0);

/** The reaction animation plus a margin: by then every node drawn so far has left. */
const ANIMATION_DONE_MS = LIMITS.reactionAnimationMs + 1_000;

test("all five reactions reach the partner both ways and are drawn once on each side", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await track(a.page);
  await track(b.page);

  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const [kind, name] of KINDS) {
      await react(from, name);
      await expect(drawn(from, kind)).toHaveCount(1);
      await expect(drawn(to, kind)).toHaveCount(1);
    }
  }
  await a.page.waitForTimeout(ANIMATION_DONE_MS);
  for (const user of [a, b]) {
    const t = await tally(user.page);
    // Five sent and five received: each exactly once, never two nodes of one event.
    for (const [kind] of KINDS) expect(t.added[kind]).toBe(2);
    expect(Math.max(...Object.values(t.maxPerKind))).toBe(1);
    await expect(drawn(user)).toHaveCount(0);
  }
});

test("rapid tapping sends one reaction, shows why the buttons wait, and never blocks messages", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await track(b.page);

  const good = button(a, "Good");
  // Eight taps in one go, faster than any interval (Playwright's own clicks wait between each other).
  await good.evaluate((el: HTMLElement) => {
    for (let i = 0; i < 8; i++) el.click();
  });
  await expect(good).toHaveAttribute("aria-disabled", "true");
  await expect(a.page.getByText("少し待つと送れます")).toBeVisible();
  // Messages have their own limit: sending works while the reactions wait.
  await a.send("still-talking");
  await expect(b.partnerBubble("still-talking")).toBeVisible();
  await b.page.waitForTimeout(ANIMATION_DONE_MS);
  expect(total(await tally(b.page))).toBe(1);
  // The wait ends by itself.
  await expect(good).not.toHaveAttribute("aria-disabled", "true");
  await expect(a.page.getByText("少し待つと送れます")).toBeHidden();
});

test("both sides reacting at once never draw more than the concurrency cap", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await track(a.page);
  await track(b.page);
  const burst = async (user: User) => {
    for (const [, name] of KINDS) await react(user, name);
  };
  await Promise.all([burst(a), burst(b)]);
  await a.page.waitForTimeout(ANIMATION_DONE_MS);
  for (const user of [a, b]) {
    const t = await tally(user.page);
    expect(t.max).toBeGreaterThan(0);
    expect(t.max).toBeLessThanOrEqual(LIMITS.reactionMaxConcurrent);
    // Over the cap means dropped, not queued: nothing is drawn after the bursts ended.
    await expect(drawn(user)).toHaveCount(0);
  }
});

test("reactions leave scrolling, typing and focus alone", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await a.page.setViewportSize({ width: 390, height: 600 });
  await pair(a, b);
  // Below the message limit (LIMITS.messageRate), enough to scroll on a phone-sized screen.
  for (let i = 0; i < 9; i++) await b.send(`line-${i}`);
  await expect(a.partnerBubble("line-8")).toBeVisible();

  // a reads further up; a reaction from b must not move the list.
  const list = a.conversation();
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await list.evaluate((el) => {
    el.scrollTop = 0;
  });
  const before = await list.evaluate((el) => el.scrollTop);
  await react(b, "Heart");
  await expect(drawn(a, "heart")).toHaveCount(1);
  expect(await list.evaluate((el) => el.scrollTop)).toBe(before);

  // Tapping a reaction while typing keeps the draft and the caret in the composer.
  await a.composer.click();
  await a.page.keyboard.type("half a ");
  await react(a, "POP");
  await expect(a.composer).toBeFocused();
  await a.page.keyboard.type("sentence");
  await expect(a.composer).toHaveValue("half a sentence");
  await a.page.getByRole("button", { name: "送信", exact: true }).click();
  await expect(b.partnerBubble("half a sentence")).toBeVisible();
});

test("ending the chat clears every reaction and none arrives afterwards", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await track(b.page);
  await react(a, "Celebrate");
  await expect(drawn(b, "celebrate")).toHaveCount(1);
  await a.leave();
  await a.expectEnded("会話を終了しました");
  await b.expectEnded("相手が会話を終了しました");
  for (const user of [a, b]) {
    await expect(drawn(user)).toHaveCount(0);
    await expect(user.page.getByRole("button", { name: "Goodを送る" })).toHaveCount(0);
  }
  await b.page.waitForTimeout(ANIMATION_DONE_MS);
  expect(total(await tally(b.page))).toBe(1);
});

test("received reactions can be turned off; sending still works both ways", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  await track(b.page);

  await b.page.getByRole("button", { name: "メニュー" }).click();
  const toggle = b.page.getByRole("switch", { name: "相手のリアクション" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await b.page.keyboard.press("Escape");

  await react(a, "Good");
  await expect(drawn(a, "good")).toHaveCount(1);
  await a.send("after-good");
  await expect(b.partnerBubble("after-good")).toBeVisible();
  expect(total(await tally(b.page))).toBe(0);
  await expect(b.page.getByText("相手のリアクション: Good")).toHaveCount(0);

  await react(b, "Laugh");
  await expect(drawn(b, "laugh")).toHaveCount(1);
  await expect(drawn(a, "laugh")).toHaveCount(1);
});

test("Reduced Motion draws a short fade instead of the float", async ({ newUser }) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await a.page.emulateMedia({ reducedMotion: "reduce" });
  await pair(a, b);
  await react(a, "Heart");
  await expect(drawn(a, "heart")).toHaveClass(/reaction-fade/);
  await expect(drawn(a, "heart")).not.toHaveClass(/reaction-float/);
  await expect(drawn(b, "heart")).toHaveClass(/reaction-float/);
});

test("reactions work in English", async ({ newUser }) => {
  const a = await newUser("alice", { locale: "en-US" });
  const b = await newUser("bob", { locale: "en-US" });
  for (const [user, waiting] of [
    [a, true],
    [b, false],
  ] as const) {
    await user.page.goto("/");
    await expect(user.page.locator("html")).toHaveAttribute("lang", "en");
    await user.page.getByRole("button", { name: "Start" }).click();
    if (waiting) await expect(user.page.getByRole("button", { name: "Start" })).toBeHidden();
  }
  for (const user of [a, b]) {
    await expect(user.page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(user.page.getByRole("group", { name: "Reactions" })).toBeVisible();
  }
  const english = (name: string) => `Send ${name}`;
  for (const [, name] of KINDS) await expect(button(a, name, english)).toBeVisible();
  await react(a, "POP", english);
  await expect(drawn(b, "pop")).toHaveCount(1);
});

test("the reaction bar fits every width from 320 to 1440 px without covering the composer", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  for (const [width, height] of [
    [320, 640],
    [375, 667],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await a.page.setViewportSize({ width, height });
    const composer = await a.composer.boundingBox();
    expect(composer, `${width} px: composer`).not.toBeNull();
    for (const [, name] of KINDS) {
      const target = button(a, name);
      await expect(target, `${width} px: ${name}`).toBeInViewport({ ratio: 1 });
      const box = await target.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual((composer?.y ?? 0) + 1);
    }
    await expect(a.composer).toBeInViewport();
    expect(
      await a.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `${width} px: no horizontal scroll`,
    ).toBe(true);
    // The previous width's reaction has gone, so exactly this one is measured.
    await expect(drawn(a)).toHaveCount(0, { timeout: ANIMATION_DONE_MS });
    await react(b, "Good");
    await expect(drawn(a, "good")).toHaveCount(1);
    // The floating reaction stays inside the conversation, never over the bar or the composer.
    const floating = await drawn(a, "good").boundingBox();
    const list = await a.conversation().boundingBox();
    if (floating && list) {
      expect(floating.y + floating.height).toBeLessThanOrEqual(list.y + list.height + 1);
    }
    const dir = process.env.REACTION_SCREENSHOTS_DIR;
    if (dir) await a.page.screenshot({ path: `${dir}/reactions-${width}.png` });
  }
});

test("a long session leaves no reaction nodes, listeners or memory behind", async ({
  newUser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "measured through the Chrome DevTools Protocol");
  test.setTimeout(120_000);
  const a = await newUser("alice");
  const b = await newUser("bob");
  await pair(a, b);
  const cdp = await a.context.newCDPSession(a.page);
  await cdp.send("Performance.enable");
  const measure = async () => {
    await a.page.waitForTimeout(ANIMATION_DONE_MS);
    await cdp.send("HeapProfiler.collectGarbage");
    const { metrics } = await cdp.send("Performance.getMetrics");
    const value = (name: string) => metrics.find((m) => m.name === name)?.value ?? 0;
    return {
      nodes: value("Nodes"),
      listeners: value("JSEventListeners"),
      heap: value("JSHeapUsedSize"),
    };
  };
  // Warm up once each way, so lazily created code and styles are not counted as growth.
  await react(a, "Good");
  await react(b, "Good");
  const baseline = await measure();

  const rounds = 4;
  for (let round = 0; round < rounds; round++) {
    await Promise.all(
      [a, b].map(async (user) => {
        for (const [, name] of KINDS) await react(user, name);
      }),
    );
  }
  await expect(drawn(a)).toHaveCount(0, { timeout: ANIMATION_DONE_MS });
  const after = await measure();
  const sent = rounds * KINDS.length * 2;
  console.log(
    `[REACT-04] ${sent} reactions: nodes ${baseline.nodes} → ${after.nodes}, listeners ${baseline.listeners} → ${after.listeners}, heap ${(baseline.heap / 1e6).toFixed(1)} MB → ${(after.heap / 1e6).toFixed(1)} MB`,
  );
  expect(after.nodes).toBeLessThanOrEqual(baseline.nodes + 20);
  expect(after.listeners).toBeLessThanOrEqual(baseline.listeners + 5);
  expect(after.heap).toBeLessThanOrEqual(baseline.heap + 3_000_000);
  await expect(a.heading()).not.toHaveText(WAITING_COPY.title);
});
