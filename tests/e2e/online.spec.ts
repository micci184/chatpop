import { expect, test } from "./fixtures";

// Landing online count (PRESENCE-02) against the real Worker and Coordinator under `vite dev`.

test("the landing page shows the real count once someone is connected", async ({ newUser }) => {
  test.setTimeout(90_000);
  const a = await newUser("alice");
  await a.start();

  // The Worker caches the total for 30 s and the Coordinator reuses it for 10 s: wait until a fresh
  // answer includes alice (`no-store` only skips the browser's own cache).
  await expect
    .poll(
      async () =>
        a.page.evaluate(
          async () =>
            (
              (await (await fetch("/api/online", { cache: "no-store" })).json()) as {
                online: number;
              }
            ).online,
        ),
      { timeout: 60_000, intervals: [2_000] },
    )
    .toBeGreaterThanOrEqual(1);

  const b = await newUser("bob");
  await b.page.goto("/");
  await expect(b.page.getByText(/^[1-9][\d,]*人がオンライン$/u)).toBeVisible();
  await expect(b.page.getByText("接続中の匿名セッション数")).toBeVisible();
});

test("a failing count shows no line and starting still works", async ({ newUser }) => {
  const a = await newUser("alice");
  await a.context.route("**/api/online", (route) => route.abort("failed"));
  await a.page.goto("/");
  await expect(a.page.getByRole("button", { name: "はじめる" })).toBeEnabled();
  await expect(a.page.getByText(/人がオンライン/u)).toHaveCount(0);
  await a.start();
});
