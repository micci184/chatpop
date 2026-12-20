import {
  createExecutionContext,
  env,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import { TRANSLATION } from "../../../src/config/translation";
import type { TranslationBudget } from "../../../src/server/durable-objects/translation-budget";
import type { AppBindings, TranslationAi } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { API_SECURITY_HEADERS } from "../../../src/server/security/headers";
import { createSessionToken, SESSION_COOKIE_NAME } from "../../../src/server/session";
import { TRANSLATION_BUDGET_NAME, utcDay } from "../../../src/server/translation/budget";
import { API_PATHS } from "../../../src/shared/protocol";

// TRANS-02: POST /api/translate against the real Worker, its checks, the TranslationBudget DO and a stand-in for
// the Workers AI binding (the real one needs a Cloudflare account and is never called from tests).

const TEST_SECRET = "integration-test-session-secret-0123456789";
const BASE = "https://chatpop.example";
/** Made-up sample text; never real chat text. */
const SAMPLE = "Hello, how are you?";

function fakeAi(reply: unknown = { translated_text: "こんにちは、元気？" }) {
  const run = vi.fn(async (_model: string, _input: unknown) => reply);
  return { ai: { run } as TranslationAi, run };
}

/** Bindings whose Matching Coordinator must never be reached by translation. */
function testEnv(overrides: Partial<AppBindings> = {}): AppBindings {
  const unreachable = {
    getByName() {
      throw new Error("the Coordinator DO must not be contacted");
    },
    get() {
      throw new Error("the Coordinator DO must not be contacted");
    },
    idFromName() {
      throw new Error("the Coordinator DO must not be contacted");
    },
  } as unknown as AppBindings["MATCHING_COORDINATOR"];
  return {
    ...env,
    SESSION_SECRET: TEST_SECRET,
    MATCHING_COORDINATOR: unreachable,
    ...overrides,
  } as AppBindings;
}

async function cookie(): Promise<string> {
  const { token } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function translateRequest(
  body: unknown,
  init: { cookie?: string; origin?: string | null; contentType?: string } = {},
): Request {
  const headers = new Headers({ "Content-Type": init.contentType ?? "application/json" });
  const origin = init.origin === undefined ? BASE : init.origin;
  if (origin !== null) headers.set("Origin", origin);
  if (init.cookie) headers.set("Cookie", init.cookie);
  return new Request(`${BASE}${API_PATHS.translate}`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function call(request: Request, bindings: AppBindings): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    request as Request<unknown, IncomingRequestCfProperties>,
    bindings,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

function budget() {
  const namespace = env.TRANSLATION_BUDGET;
  return namespace.get(namespace.idFromName(TRANSLATION_BUDGET_NAME));
}

async function setDayUsed(used: number): Promise<void> {
  await runInDurableObject(budget(), async (instance: TranslationBudget, state) => {
    await state.storage.put("day", { day: utcDay(Date.now()), used });
    // Drop the instance's in-memory copy so it reads storage again.
    (instance as unknown as { day: unknown }).day = null;
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await setDayUsed(0);
});

describe("POST /api/translate", () => {
  it("translates one message with Workers AI, no-store, without the Coordinator", async () => {
    const { ai, run } = fakeAi();
    const res = await call(
      translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
      testEnv({ AI: ai }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ translation: "こんにちは、元気？" });
    for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
      expect(res.headers.get(name)).toBe(value);
    }
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    // Only the text and the model's language codes go to the model: no session, IP or partner data.
    expect(run).toHaveBeenCalledWith(TRANSLATION.model, {
      text: SAMPLE,
      source_lang: "en",
      target_lang: "ja",
    });
  });

  it("maps both Chinese scripts to the model's zh", async () => {
    const { ai, run } = fakeAi({ translated_text: "你好" });
    await call(
      translateRequest(
        { text: SAMPLE, source: "en", target: "zh-Hant" },
        { cookie: await cookie() },
      ),
      testEnv({ AI: ai }),
    );
    expect(run.mock.calls[0]?.[1]).toMatchObject({ target_lang: "zh" });
  });

  it.each([
    ["another origin", { origin: "https://evil.example" }, 403, "forbidden_origin"],
    ["no origin", { origin: null }, 403, "forbidden_origin"],
    ["a form post", { contentType: "text/plain" }, 415, "unsupported_media_type"],
  ] as const)("refuses %s before anything else", async (_name, init, status, error) => {
    const { ai, run } = fakeAi();
    const res = await call(
      translateRequest(
        { text: SAMPLE, source: "en", target: "ja" },
        { cookie: await cookie(), ...init },
      ),
      testEnv({ AI: ai }),
    );
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses without a valid session", async () => {
    const { ai, run } = fakeAi();
    for (const sessionCookie of [undefined, `${SESSION_COOKIE_NAME}=forged.token`]) {
      const res = await call(
        translateRequest(
          { text: SAMPLE, source: "en", target: "ja" },
          sessionCookie ? { cookie: sessionCookie } : {},
        ),
        testEnv({ AI: ai }),
      );
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "session_invalid" });
    }
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ["TRANSLATION_STOP on", { TRANSLATION_STOP: "on" }],
    ["TRANSLATION_STOP misconfigured", { TRANSLATION_STOP: "yes" }],
    ["the emergency stop", { EMERGENCY_STOP: "on" }],
  ])("is unavailable with %s", async (_name, vars) => {
    const { ai, run } = fakeAi();
    const res = await call(
      translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
      testEnv({ AI: ai, ...(vars as Partial<AppBindings>) }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "service_unavailable" });
    expect(run).not.toHaveBeenCalled();
  });

  it("is unavailable until the operator adds the Workers AI binding", async () => {
    // wrangler.jsonc ships without it (docs/deployment.md).
    expect("AI" in env).toBe(false);
    const res = await call(
      translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
      testEnv(),
    );
    expect(res.status).toBe(503);
  });

  it.each([
    [
      "over the message length",
      { text: "あ".repeat(LIMITS.messageMaxCodePoints + 1), source: "ja", target: "en" },
    ],
    [
      "too many line breaks",
      { text: "a\n".repeat(LIMITS.messageMaxLineBreaks + 1), source: "en", target: "ja" },
    ],
    ["the same language", { text: SAMPLE, source: "en", target: "en" }],
    ["one Chinese script to the other", { text: "你們好", source: "zh-Hant", target: "zh-Hans" }],
    ["an unknown language", { text: SAMPLE, source: "de", target: "ja" }],
    ["an extra field", { text: SAMPLE, source: "en", target: "ja", matchId: "x" }],
    ["empty text", { text: "", source: "en", target: "ja" }],
    ["not JSON", "{"],
  ])("refuses %s", async (_name, body) => {
    const { ai, run } = fakeAi();
    const res = await call(translateRequest(body, { cookie: await cookie() }), testEnv({ AI: ai }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_request" });
    expect(run).not.toHaveBeenCalled();
  });

  it("limits each session per minute", async () => {
    const { ai, run } = fakeAi();
    const bindings = testEnv({ AI: ai });
    const sessionCookie = await cookie();
    const request = () =>
      translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: sessionCookie });
    for (let i = 0; i < TRANSLATION.perSessionPerMinute; i += 1) {
      expect((await call(request(), bindings)).status).toBe(200);
    }
    const over = await call(request(), bindings);
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "rate_limited" });
    expect(run).toHaveBeenCalledTimes(TRANSLATION.perSessionPerMinute);
    // Another session is not affected.
    const other = await call(
      translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
      bindings,
    );
    expect(other.status).toBe(200);
  });

  it("stops at the daily cap for the whole service", async () => {
    await setDayUsed(TRANSLATION.dailyCap - 1);
    const { ai, run } = fakeAi();
    const bindings = testEnv({ AI: ai });
    const send = async () =>
      call(
        translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
        bindings,
      );
    expect((await send()).status).toBe(200);
    const capped = await send();
    expect(capped.status).toBe(429);
    expect(await capped.json()).toEqual({ error: "capacity_reached" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("answers 503 when the budget cannot be reached, without calling the model", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ai, run } = fakeAi();
    const broken = {
      idFromName: () => ({}),
      get: () => ({
        take: async () => {
          throw new Error("budget unavailable");
        },
      }),
    } as unknown as AppBindings["TRANSLATION_BUDGET"];
    const res = await call(
      translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
      testEnv({ AI: ai, TRANSLATION_BUDGET: broken }),
    );
    expect(res.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it("answers 503 and logs only a category when the model fails or returns nothing usable", async () => {
    const logs: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: unknown) => logs.push(String(line)));
    for (const ai of [
      {
        run: async () => {
          throw new Error(`model failed on ${SAMPLE}`);
        },
      },
      fakeAi({ translated_text: "" }).ai,
      fakeAi({ something: "else" }).ai,
    ] as TranslationAi[]) {
      const res = await call(
        translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
        testEnv({ AI: ai }),
      );
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "service_unavailable" });
    }
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      expect(Object.keys(JSON.parse(line)).sort()).toEqual(["category", "event"]);
      expect(line).not.toContain("Hello");
    }
  });

  it("stores nothing but the day's count", async () => {
    const { ai } = fakeAi();
    await call(
      translateRequest({ text: SAMPLE, source: "en", target: "ja" }, { cookie: await cookie() }),
      testEnv({ AI: ai }),
    );
    await runInDurableObject(budget(), async (_instance, state) => {
      const stored = await state.storage.list();
      expect([...stored.keys()]).toEqual(["day"]);
      expect(stored.get("day")).toEqual({ day: utcDay(Date.now()), used: 1 });
      expect(JSON.stringify([...stored.values()])).not.toContain("Hello");
    });
  });
});
