import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { createSessionToken, SESSION_COOKIE_NAME } from "../../../src/server/session";
import { HttpErrorBodySchema, SessionInfoResponseSchema } from "../../../src/shared/schemas";

// Test-only key; real values live in `.dev.vars` / `wrangler secret`.
const TEST_SECRET = "integration-test-session-secret-0123456789";

/**
 * The bindings of wrangler.jsonc as deployed: the required secret, and no development variables. Built
 * explicitly so a developer's local `.dev.vars` cannot change what these tests observe.
 */
function productionEnv(): AppBindings {
  const { DEV_TURNSTILE_STUB: _ignored, ...rest } = env as AppBindings;
  return { ...rest, SESSION_SECRET: TEST_SECRET };
}

function devEnv(): AppBindings {
  return { ...productionEnv(), DEV_TURNSTILE_STUB: "true" };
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
    body: init.body ?? JSON.stringify({ turnstileToken: "dev-token" }),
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
  it("issues a session with a hardened cookie (development stub)", async () => {
    const before = Date.now();
    const res = await call(postSession(LOCAL), devEnv());
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const body = SessionInfoResponseSchema.parse(await res.json());
    expect(body.v).toBe(1);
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
    const a = cookiePair(await call(postSession(LOCAL), devEnv()));
    const b = cookiePair(await call(postSession(LOCAL), devEnv()));
    expect(a).not.toBe(b);
  });

  it("accepts a JSON content type with parameters", async () => {
    const res = await call(
      postSession(LOCAL, { contentType: "application/json; charset=utf-8" }),
      devEnv(),
    );
    expect(res.status).toBe(201);
  });

  it("rejects a missing Origin", async () => {
    await expectError(
      await call(postSession(LOCAL, { origin: null }), devEnv()),
      403,
      "forbidden_origin",
    );
  });

  it.each(["https://evil.example", "null", "http://localhost:3000", "https://localhost:5173"])(
    "rejects the cross-site Origin %s",
    async (origin) => {
      await expectError(
        await call(postSession(LOCAL, { origin }), devEnv()),
        403,
        "forbidden_origin",
      );
    },
  );

  it.each(["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"])(
    "rejects content type %s",
    async (contentType) => {
      await expectError(
        await call(postSession(LOCAL, { contentType }), devEnv()),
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
    await expectError(await call(postSession(LOCAL, { body }), devEnv()), 400, "invalid_request");
  });

  it("never enables the development stub in the production configuration", async () => {
    // Same request that succeeds in development, but without the flag: Turnstile (I-19) is required.
    await expectError(await call(postSession(LOCAL), productionEnv()), 403, "turnstile_failed");
    await expectError(await call(postSession(PROD), productionEnv()), 403, "turnstile_failed");
  });

  it("ignores the development flag on a non-loopback host", async () => {
    await expectError(await call(postSession(PROD), devEnv()), 403, "turnstile_failed");
  });

  it("fails closed without a usable SESSION_SECRET", async () => {
    for (const secret of ["", "short"]) {
      const res = await call(postSession(LOCAL), { ...devEnv(), SESSION_SECRET: secret });
      await expectError(res, 500, "internal_error");
    }
  });
});

describe("GET /api/session", () => {
  it("returns the session issued by POST", async () => {
    const created = await call(postSession(LOCAL), devEnv());
    const { sessionExpiresAt } = SessionInfoResponseSchema.parse(await created.json());

    const res = await call(getSession(LOCAL, `other=1; ${cookiePair(created)}`), devEnv());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(SessionInfoResponseSchema.parse(await res.json())).toEqual({ v: 1, sessionExpiresAt });
  });

  it("rejects a request without a cookie", async () => {
    const res = await call(getSession(PROD), productionEnv());
    await expectError(res, 401, "session_invalid");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects an expired session", async () => {
    const issuedAt = Date.now() - LIMITS.sessionTtlMs - 1;
    const { token } = await createSessionToken(TEST_SECRET, issuedAt, LIMITS.sessionTtlMs);
    const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${token}`), productionEnv());
    await expectError(res, 401, "session_invalid");
  });

  it("rejects a tampered signature", async () => {
    const { token } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
    const tampered = token.slice(0, -2) + (token.at(-2) === "A" ? "B" : "A") + token.at(-1);
    const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${tampered}`), productionEnv());
    await expectError(res, 401, "session_invalid");
  });

  it("rejects a session signed with another secret", async () => {
    const { token } = await createSessionToken(
      "some-other-secret-0123456789abcdefghij",
      Date.now(),
      LIMITS.sessionTtlMs,
    );
    const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${token}`), productionEnv());
    await expectError(res, 401, "session_invalid");
  });

  it.each(["garbage", "v1.a.b.c", "%00", `v1.${"A".repeat(43)}.1.${"A".repeat(43)}`])(
    "rejects the malformed cookie %j",
    async (value) => {
      const res = await call(getSession(PROD, `${SESSION_COOKIE_NAME}=${value}`), productionEnv());
      await expectError(res, 401, "session_invalid");
    },
  );

  it("does not create a session", async () => {
    const res = await call(getSession(LOCAL), devEnv());
    await expectError(res, 401, "session_invalid");
  });
});
