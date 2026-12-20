import {
  type Browser,
  type BrowserContext,
  test as base,
  expect,
  type Page,
} from "@playwright/test";
import { LIMITS } from "../../src/config/limits";
import { SESSION_COOKIE_NAME, serializeSessionCookie } from "../../src/server/session/cookie";
import { createSessionToken } from "../../src/server/session/token";
import { PROTOCOL_VERSION } from "../../src/shared/protocol/constants";
import { TURNSTILE_DUMMY_TOKEN, TURNSTILE_ORIGIN } from "../../src/shared/turnstile";
import { E2E_BASE_URL, E2E_SESSION_SECRET } from "./env";

/**
 * E2E fixtures: one `User` per independent browser context (own cookies = own anonymous session).
 *
 * No request leaves the machine. Everything but the local server is aborted, and the two places where the
 * start flow talks to Cloudflare's challenge service are replaced, in the browser only:
 *
 * 1. the Turnstile script: a stub whose widget hands the published dummy token to the app at once;
 * 2. `POST /api/session`: the Worker would call Siteverify (a third-party request), so the browser's
 *    request is answered here instead, after checking it carries the dummy token, with the `Set-Cookie`
 *    the Worker would send: a token signed with the E2E server's test `SESSION_SECRET`.
 *
 * Everything after that (the `GET /api/session` preflight, the WebSocket, matching, relay, block/report)
 * runs against the real server. Turnstile + Siteverify themselves are covered by the Vitest suites
 * (tests/unit/turnstile.test.ts, tests/integration/workerd/session.test.ts) with a mocked fetch.
 */

/** Turnstile stub: renders nothing visible and reports the dummy token, as a passing test sitekey does. */
const TURNSTILE_STUB = `window.turnstile = {
  render(container, options) {
    setTimeout(() => options.callback && options.callback(${JSON.stringify(TURNSTILE_DUMMY_TOKEN)}), 0);
    return "e2e-widget";
  },
  reset() {},
  remove() {},
};`;

/**
 * Get a session without the landing page: the same `POST /api/session` the human check sends, answered
 * by the route in `isolate`. For tests that open raw WebSockets.
 */
export async function grantSession(page: Page): Promise<void> {
  const status = await page.evaluate(
    async (token) =>
      (
        await fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ turnstileToken: token }),
        })
      ).status,
    TURNSTILE_DUMMY_TOKEN,
  );
  expect(status).toBe(201);
}

/**
 * Keep `context` on the local server. Requests that try to go elsewhere (the Turnstile script excepted,
 * which is stubbed) are aborted and recorded in `blocked`: each test asserts it stays empty, so the app
 * makes no third-party request in any flow under test.
 */
async function isolate(context: BrowserContext, blocked: string[]): Promise<void> {
  await context.route(
    (url) => url.origin !== E2E_BASE_URL,
    (route) => {
      const url = new URL(route.request().url());
      if (url.origin === TURNSTILE_ORIGIN && url.pathname === "/turnstile/v0/api.js") {
        return route.fulfill({ contentType: "text/javascript", body: TURNSTILE_STUB });
      }
      blocked.push(url.origin);
      return route.abort("blockedbyclient");
    },
  );
  await context.route(`${E2E_BASE_URL}/api/session`, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    expect(request.postDataJSON()).toEqual({ turnstileToken: TURNSTILE_DUMMY_TOKEN });
    // Signed exactly as the Worker signs it, and set through the same `Set-Cookie` header (Chromium).
    const { token, session } = await createSessionToken(
      E2E_SESSION_SECRET,
      Date.now(),
      LIMITS.sessionTtlMs,
    );
    // Playwright's WebKit refuses a `Secure` cookie from `Set-Cookie` on http://localhost, and refusing one
    // from a fulfilled response crashes its network process. There the same cookie is stored through
    // Playwright instead (the deployed site is HTTPS, where Safari keeps the header's cookie); everything
    // after this request stays real.
    const webkit = context.browser()?.browserType().name() === "webkit";
    if (webkit) {
      await context.addCookies([
        {
          name: SESSION_COOKIE_NAME,
          value: token,
          url: `${E2E_BASE_URL}/`,
          secure: true,
          httpOnly: true,
          sameSite: "Strict",
          expires: Math.floor(session.expiresAt / 1000),
        },
      ]);
    }
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      headers: {
        ...(webkit ? {} : { "Set-Cookie": serializeSessionCookie(token) }),
        "Cache-Control": "no-store",
      },
      body: JSON.stringify({ v: PROTOCOL_VERSION, sessionExpiresAt: session.expiresAt }),
    });
  });
}

/** One anonymous user in its own browser context. */
export class User {
  constructor(
    readonly name: string,
    readonly context: BrowserContext,
    readonly page: Page,
  ) {}

  get composer() {
    return this.page.getByRole("textbox", { name: "メッセージ" });
  }

  heading() {
    return this.page.getByRole("heading", { level: 1 });
  }

  /** Landing → CTA (starting is the consent) → (stubbed) human check → waiting or chat. */
  async start(): Promise<void> {
    await this.page.goto("/");
    await this.page.getByRole("button", { name: "はじめる" }).click();
    await expect(this.page.getByRole("button", { name: "はじめる" })).toBeHidden();
  }

  async expectInChat(): Promise<void> {
    await expect(this.composer).toBeVisible();
  }

  async send(text: string): Promise<void> {
    await this.composer.fill(text);
    await this.page.getByRole("button", { name: "送信" }).click();
    await expect(this.ownBubble(text)).toBeVisible();
  }

  /** A partner bubble whose text is exactly `text` (author prefix is screen-reader-only). */
  partnerBubble(text: string) {
    return this.conversation().locator("p", { hasText: `相手: ${text}` });
  }

  ownBubble(text: string) {
    return this.conversation().locator("p", { hasText: `あなた: ${text}` });
  }

  /** The message list (not the live region that also announces messages). */
  conversation() {
    return this.page.getByRole("region", { name: "会話" });
  }

  /** Every message on the page, own and partner, as rendered text (author prefix included). */
  async messageTexts(): Promise<string[]> {
    return this.conversation().locator("p").allTextContents();
  }

  async openMenuItem(name: string): Promise<void> {
    await this.page.getByRole("button", { name: "メニュー" }).click();
    await this.page.getByRole("button", { name }).click();
  }

  async leave(): Promise<void> {
    await this.openMenuItem("会話を終了する");
    await this.page.getByRole("dialog").getByRole("button", { name: "あいさつせずに終了" }).click();
  }

  async expectEnded(title: string): Promise<void> {
    await expect(this.heading()).toHaveText(title);
  }
}

/**
 * The key that moves focus to the next element of any kind. WebKit, like Safari's default setting, stops
 * only on text fields with Tab; Option+Tab (Alt) reaches buttons and links too.
 */
export function tabKey(page: Page, options: { back?: boolean } = {}): string {
  const webkit = page.context().browser()?.browserType().name() === "webkit";
  return `${options.back ? "Shift+" : ""}${webkit ? "Alt+" : ""}Tab`;
}

/** Types into a searchable country / subdivision field (UI-09) and clicks the option named `option`. */
export async function choose(
  page: Page,
  field: string,
  text: string,
  option: string,
): Promise<void> {
  const input = page.getByRole("combobox", { name: field, exact: true });
  await input.fill(text);
  await page
    .getByRole("listbox", { name: field, exact: true })
    .getByRole("option", { name: option, exact: true })
    .click();
  await expect(input).toHaveValue(option);
}

export const test = base.extend<{
  /** A user in its own browser context; `locale` sets the browser's language (default ja-JP). */
  newUser: (name: string, options?: { locale?: string }) => Promise<User>;
}>({
  newUser: async ({ browser }: { browser: Browser }, use) => {
    const contexts: BrowserContext[] = [];
    const blocked: string[] = [];
    await use(async (name, options = {}) => {
      const context = await browser.newContext(options.locale ? { locale: options.locale } : {});
      contexts.push(context);
      await isolate(context, blocked);
      const page = await context.newPage();
      return new User(name, context, page);
    });
    // Closing the contexts closes every socket, so no user of this test is left in the queue.
    await Promise.all(contexts.map((context) => context.close()));
    expect(blocked, "requests to anything but the local server").toEqual([]);
  },
});

export { expect };
