import { choose, expect, tabKey, test } from "./fixtures";

// UI-09: the searchable country / region and subdivision fields in a real browser. The profile reaching
// the partner is covered in chat.spec.ts (ja, ko); the search itself in tests/unit/client.

test("choosing a country and its subdivision by typing in English", async ({ newUser }) => {
  const a = await newUser("alice", { locale: "en-US" });
  await a.page.goto("/");
  await choose(a.page, "Country / region", "kor", "South Korea");
  await expect(a.page.getByRole("combobox", { name: "Province / city" })).toBeEnabled();
  await choose(a.page, "Province / city", "seo", "Seoul");
  // Another language's name and an alias find the same country.
  await choose(a.page, "Country / region", "日本", "Japan");
  await expect(a.page.getByRole("combobox", { name: "Prefecture" })).toHaveValue("");
  await choose(a.page, "Prefecture", "도쿄", "Tokyo");
  await choose(a.page, "Country / region", "USA", "United States");
  await expect(a.page.getByRole("combobox", { name: "State" })).toHaveValue("");
});

test("the fields work with the keyboard alone", async ({ newUser }) => {
  const a = await newUser("alice");
  const { page } = a;
  await page.goto("/");
  // The country field is disabled while its list loads, and Tab skips a disabled field: wait for it first
  // (slow CI runners load it after the first key presses).
  await expect(page.getByRole("combobox", { name: "国・地域" })).toBeEnabled();
  await page.getByLabel("ニックネーム").focus();
  // Nickname → age group → country.
  await page.keyboard.press(tabKey(page));
  await page.keyboard.press(tabKey(page));
  const country = page.getByRole("combobox", { name: "国・地域" });
  await expect(country).toBeFocused();
  // No match: a plain note instead of an empty list.
  await page.keyboard.type("zzz");
  await expect(page.getByText("候補はありません")).toBeVisible();
  await expect(country).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(country).toHaveValue("");
  await page.keyboard.type("japan");
  await page.keyboard.press("ArrowDown");
  await expect(country).toHaveAttribute("aria-activedescendant", /option/);
  await page.keyboard.press("Enter");
  await expect(country).toHaveValue("日本");
  await expect(country).toBeFocused();

  // The clear button, then the prefecture field.
  await page.keyboard.press(tabKey(page));
  await expect(page.getByRole("button", { name: "選択を解除" })).toBeFocused();
  const prefecture = page.getByRole("combobox", { name: "都道府県" });
  // Its list loads after the country is chosen; Tab would skip it while it is disabled.
  await expect(prefecture).toBeEnabled();
  await page.keyboard.press(tabKey(page));
  await expect(prefecture).toBeFocused();
  await page.keyboard.type("とうきょう");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.type("東京");
  await page.keyboard.press("Enter");
  await expect(prefecture).toHaveValue("東京都");

  // Tab never chooses: typed text that was not chosen is dropped.
  await prefecture.focus();
  await page.keyboard.type("大阪");
  await page.keyboard.press(tabKey(page));
  await expect(prefecture).toHaveValue("東京都");
});

test("the open list fits every width and stays inside the visible area", async ({ newUser }) => {
  const a = await newUser("alice");
  const { page } = a;
  await page.goto("/");
  const dir = process.env.REGION_SCREENSHOTS_DIR;
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    const country = page.getByRole("combobox", { name: "国・地域" });
    await country.click();
    const list = page.getByRole("listbox", { name: "国・地域" });
    await expect(list).toBeVisible();
    const box = await list.boundingBox();
    expect(box, `${width} px: list`).not.toBeNull();
    // The list is on screen: the page scrolls to make room below the field if needed.
    expect((box?.y ?? 0) + (box?.height ?? 0), `${width} px: list bottom`).toBeLessThanOrEqual(
      height,
    );
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true);
    // Options are touch-sized; the list scrolls inside itself, the page never sideways.
    const row = await list.getByRole("option").nth(1).boundingBox();
    expect(row?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(
      await list.evaluate((el) => el.scrollHeight > el.clientHeight),
      `${width} px: list scrolls`,
    ).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (dir) await page.screenshot({ path: `${dir}/country-open-${width}.png` });
    await country.fill("kor");
    if (dir) await page.screenshot({ path: `${dir}/country-search-${width}.png` });
    await country.press("Escape");
    await country.press("Escape");
  }
});
