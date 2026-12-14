import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { createSessionToken, SESSION_COOKIE_NAME } from "../../../src/server/session";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import { HttpErrorBodySchema, SessionInfoResponseSchema } from "../../../src/shared/schemas";
import { TURNSTILE_ACTION, TURNSTILE_TEST_SECRET_KEYS } from "../../../src/shared/turnstile";

// Test-only key; real values live in `.dev.vars` / `wrangler secret`.
const TEST_SECRET = "integration-test-session-secret-0123456789";

/** A made-up Turnstile secret in the shape of a real one (never a real key). */
const FAKE_TURNSTILE_SECRET = "0x4AAAAAAA-integration-test-not-a-real-secret";

/**
 * The bindings of wrangler.jsonc plus test-only secrets. Like `.dev.vars.example`, the Turnstile secret is
 * Cloudflare's public "always passes" test key. Vitest compiles the Worker like `vite dev`
 * (`import.meta.env.DEV`), so that key is accepted on loopback hosts; requests to `PROD` see the same
 * verifier as a deployed build. The build itself is checked in
 * tests/integration/routing/turnstile-build.test.ts. Siteverify is always mocked: no test reaches the network.
 */
function testEnv(): AppBindings {
  return {
    ...env,
    SESSION_SECRET: TEST_SECRET,
    TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEYS.pass,
  };
}

/** Bindings as deployed: a real-looking secret, so hostname and action are checked. */
function prodEnv(): AppBindings {
  return { ...testEnv(), TURNSTILE_SECRET_KEY: FAKE_TURNSTILE_SECRET };
}

/** What Siteverify answers for test secret keys: hostname example.com, no action. */
const TEST_KEY_ANSWER = { success: true, hostname: "example.com", "error-codes": [] };
const PROD_ANSWER = { success: true, hostname: "chatpop.example", action: TURNSTILE_ACTION };

let siteverify: ReturnType<typeof vi.fn<typeof fetch>>;

function answerSiteverify(make: () => Response | Promise<Response>): void {
  siteverify.mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      throw new Error(`unexpected fetch ${url}`);
    }
    return make();
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  siteverify = vi.fn<typeof fetch>();
  vi.spyOn(globalThis, "fetch").mockImplementation(siteverify);
  answerSiteverify(() => json(TEST_KEY_ANSWER));
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Turnstile tokens are single-use: every request gets its own. */
function freshTokenBody(): string {
  return JSON.stringify({ turnstileToken: `token-${crypto.randomUUID()}` });
}

const LOCAL = "http://localhost:5173";
const PROD = "https://chatpop.example";

async function call(request: Request, bindings: AppBindings): Promise<Response> {
  const ctx = createExecutionContext();
  // Requests built in tests carry no `cf` properties; the handler does not read them.
  const res = await worker.fetch(
    request as Request<unknown, IncomingRequestCfProperties>,
    bindings,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

function postSession(
  base: string,
  init: { origin?: string | null; contentType?: string; body?: string } = {},
): Request {
  const headers = new Headers();
  const origin = init.origin === undefined ? base : init.origin;
  if (origin !== null) headers.set("Origin", origin);
  headers.set("Content-Type", init.contentType ?? "application/json");
  return new Request(`${base}/api/session`, {
    method: "POST",
    headers,
    body: init.body ?? freshTokenBody(),
  });
}

function getSession(base: string, cookie?: string): Request {
  return new Request(`${base}/api/session`, cookie ? { headers: { Cookie: cookie } } : {});
}

async function expectError(res: Response, status: number, error: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(res.headers.get("Set-Cookie")).toBeNull();
  const body = HttpErrorBodySchema.parse(await res.json());
  expect(body).toEqual({ error });
}

function cookiePair(res: Response): string {
  const header = res.headers.get("Set-Cookie") ?? "";
  return header.split(";")[0] ?? "";
}

describe("POST /api/session", () => {
  it("issues a session with a hardened cookie (local test keys)", async () => {
    const before = Date.now();
    const res = await call(postSession(LOCAL), testEnv());
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const body = SessionInfoResponseSchema.parse(await res.json());
    expect(body.v).toBe(PROTOCOL_VERSION);
    expect(body.sessionExpiresAt).toBeGreaterThanOrEqual(before + LIMITS.sessionTtlMs);
    expect(body.sessionExpiresAt).toBeLessThanOrEqual(Date.now() + LIMITS.sessionTtlMs);

    const setCookie = res.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toMatch(new RegExp(`^${SESSION_COOKIE_NAME}=v1\\.`));
    expect(setCookie).toContain(`Max-Age=${LIMITS.sessionTtlMs / 1000}`);
    for (const attr of ["Path=/", "Secure", "HttpOnly", "SameSite=Strict"]) {
      expect(setCookie.split("; ")).toContain(attr);
    }
  });

  it("issues a new session each time", async () => {
    const a = cookiePair(await call(postSession(LOCAL), testEnv()));
    const b = cookiePair(await call(postSession(LOCAL), testEnv()));
    expect(a).not.toBe(b);
  });

  it("accepts a JSON content type with parameters", async () => {
    const res = await call(
      postSession(LOCAL, { contentType: "application/json; charset=utf-8" }),
      testEnv(),
    );
    expect(res.status).toBe(201);
  });

  it("rejects a missing Origin", async () => {
    await expectError(
      await call(postSession(LOCAL, { origin: null }), testEnv()),
      403,
      "forbidden_origin",
    );
  });

  it.each(["https://evil.example", "null", "http://localhost:3000", "https://localhost:5173"])(
    "rejects the cross-site Origin %s",
    async (origin) => {
      await expectError(
        await call(postSession(LOCAL, { origin }), testEnv()),
        403,
        "forbidden_origin",
      );
    },
  );

  it.each(["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"])(
    "rejects content type %s",
    async (contentType) => {
      await expectError(
        await call(postSession(LOCAL, { contentType }), testEnv()),
        415,
        "unsupported_media_type",
      );
    },
  );

  it.each([
    ["not JSON", "{"],
    ["an empty body", ""],
    ["a non-object", "[]"],
    ["a missing token", "{}"],
    ["an empty token", JSON.stringify({ turnstileToken: "" })],
    ["a non-string token", JSON.stringify({ turnstileToken: 1 })],
    ["an extra field", JSON.stringify({ turnstileToken: "t", sessionId: "x" })],
    [
      "a too long token",
      JSON.stringify({ turnstileToken: "t".repeat(LIMITS.turnstileTokenMaxLength + 1) }),
    ],
    ["an oversized body", JSON.stringify({ turnstileToken: "t", pad: "x".repeat(8 * 1024) })],
  ])("rejects %s", async (_name, body) => {
    await expectError(await call(postSession(LOCAL, { body }), testEnv()), 400, "invalid_request");
  });

  it("does not call Siteverify for an invalid request", async () => {
    await call(postSession(LOCAL, { body: "{}" }), testEnv());
    await call(postSession(LOCAL, { origin: "https://evil.example" }), testEnv());
    expect(siteverify).not.toHaveBeenCalled();
  });

  it("fails closed without a usable SESSION_SECRET", async () => {
    for (const secret of ["", "short"]) {
      const res = await call(postSession(LOCAL), { ...testEnv(), SESSION_SECRET: secret });
      await expectError(res, 500, "internal_error");
    }
  });
});

describe("POST /api/session — Turnstile", () => {
  it("issues a session when Siteverify confirms this host and action", async () => {
    answerSiteverify(() => json(PROD_ANSWER));
    const res = await call(postSession(PROD), prodEnv());
    expect(res.status).toBe(201);
    expect(siteverify).toHaveBeenCalledTimes(1);
    const form = siteverify.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(form.get("secret")).toBe(FAKE_TURNSTILE_SECRET);
    expect(form.has("remoteip")).toBe(false);
  });

  it.each([
    ["success:false", () => json({ success: false, "error-codes": ["invalid-input-response"] })],
    [
      "timeout-or-duplicate",
      () => json({ success: false, "error-codes": ["timeout-or-duplicate"] }),
    ],
    ["a hostname mismatch", () => json({ ...PROD_ANSWER, hostname: "evil.example" })],
    ["an action mismatch", () => json({ ...PROD_ANSWER, action: "login" })],
  ])("rejects the token on %s (403)", async (_, make) => {
    answerSiteverify(make);
    await expectError(await call(postSession(PROD), prodEnv()), 403, "turnstile_failed");
  });

  it.each([
    ["HTTP 500", () => json(PROD_ANSWER, 500)],
    ["a malformed answer", () => new Response("not json")],
    [
      "a network error",
      () => {
        throw new TypeError("network down");
      },
    ],
  ])("fails closed as an outage on %s (503)", async (_, make) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answerSiteverify(make);
    await expectError(await call(postSession(PROD), prodEnv()), 503, "service_unavailable");
  });

  it("rejects a replayed token", async () => {
    answerSiteverify(() => json(PROD_ANSWER));
    const body = freshTokenBody();
    expect((await call(postSession(PROD, { body }), prodEnv())).status).toBe(201);
    await expectError(await call(postSession(PROD, { body }), prodEnv()), 403, "turnstile_failed");
    expect(siteverify).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a missing secret", ""],
    ["a test secret on a non-loopback host", TURNSTILE_TEST_SECRET_KEYS.pass],
  ])("fails closed with %s, before calling Siteverify", async (_, secret) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call(postSession(PROD), { ...prodEnv(), TURNSTILE_SECRET_KEY: secret });
    await expectError(res, 500, "internal_error");
    expect(siteverify).not.toHaveBeenCalled();
  });
});

describe("GET /api/session", () => {
  it("returns the session issued by POST", async () => {
    const created = await call(postSession(LOCAL), testEnv());
    const { sessionExpiresAt } = SessionInfoResponseSchema.parse(await created.json());

    const res = await call(getSession(LOCAL, `other=1; ${cookiePair(created)}`), testEnv());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(SessionInfoResponseSchema.parse(await res.json())).toEqual({ v: 11, sessionExpiresAt });
  });

  it("rejects a request without a cookie", async () => {
    const res = await call(getSession(PROD), testEnv());
    await expectError(res, 401, "session_invalid");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects an expired session", async () => {
    const issuedAt = Date.now() - LIMITS.sessionTtlMs - 1;
    const { token } = await createSessionToken(TEST_SECRET, issuedAt, LIMITS.sessionTtlMs);
    const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${token}`), testEnv());
    await expectError(res, 401, "session_invalid");
  });

  it("rejects a tampered signature", async () => {
    const { token } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
    const tampered = token.slice(0, -2) + (token.at(-2) === "A" ? "B" : "A") + token.at(-1);
    const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${tampered}`), testEnv());
    await expectError(res, 401, "session_invalid");
  });

  it("rejects a session signed with another secret", async () => {
    const { token } = await createSessionToken(
      "some-other-secret-0123456789abcdefghij",
      Date.now(),
      LIMITS.sessionTtlMs,
    );
    const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${token}`), testEnv());
    await expectError(res, 401, "session_invalid");
  });

  it.each(["garbage", "v1.a.b.c", "%00", `v1.${"A".repeat(43)}.1.${"A".repeat(43)}`])(
    "rejects the malformed cookie %j",
    async (value) => {
      const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${value}`), testEnv());
      await expectError(res, 401, "session_invalid");
    },
  );

  it("fails closed without a usable SESSION_SECRET, even without a cookie", async () => {
    for (const secret of ["", "short"]) {
      const res = await call(getSession(PROD), { ...testEnv(), SESSION_SECRET: secret });
      await expectError(res, 500, "internal_error");
    }
  });

  it("finds the session cookie in a second Cookie header", async () => {
    const created = await call(postSession(LOCAL), testEnv());
    const headers = new Headers();
    headers.append("Cookie", "other=1");
    headers.append("Cookie", cookiePair(created));
    const res = await call(new Request(`${LOCAL}/api/session`, { headers }), testEnv());
    expect(res.status).toBe(200);
  });

  it("does not create a session", async () => {
    const res = await call(getSession(LOCAL), testEnv());
    await expectError(res, 401, "session_invalid");
  });
});

describe("emergency stop (I-20)", () => {
  const stopped = (value: string): AppBindings =>
    ({ ...testEnv(), EMERGENCY_STOP: value }) as unknown as AppBindings;

  it.each(["on", "yes"])(
    "answers POST and GET with 503 service_unavailable before anything else (EMERGENCY_STOP=%s)",
    async (value) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      // Even a request that would fail every other check is answered 503, without calling Siteverify.
      const post = await call(postSession(LOCAL, { origin: null, body: "{" }), stopped(value));
      await expectError(post, 503, "service_unavailable");
      expect(post.headers.get("Cache-Control")).toBe("no-store");
      const created = await call(postSession(LOCAL), testEnv());
      const get = await call(getSession(LOCAL, cookiePair(created)), stopped(value));
      await expectError(get, 503, "service_unavailable");
      expect(get.headers.get("Cache-Control")).toBe("no-store");
      expect(siteverify).toHaveBeenCalledTimes(1);
    },
  );

  it("runs normally when EMERGENCY_STOP is off", async () => {
    const res = await call(postSession(LOCAL), stopped("off"));
    expect(res.status).toBe(201);
  });
});
