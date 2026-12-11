import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveVerifyHuman } from "../../src/server/security/human-verification";
import {
  SITEVERIFY_ATTEMPTS,
  SITEVERIFY_URL,
  TokenReplayGuard,
  TurnstileSecretError,
  type VerifyTurnstileOptions,
  verifyTurnstile,
} from "../../src/server/security/turnstile";
import {
  isTurnstileTestKey,
  TURNSTILE_ACTION,
  TURNSTILE_DUMMY_TOKEN,
  TURNSTILE_TEST_SECRET_KEYS,
  TURNSTILE_TEST_SITE_KEYS,
} from "../../src/shared/turnstile";

// A made-up secret in the shape of a real one; never a real key.
const SECRET = "0x4AAAAAAA-unit-test-not-a-real-secret";
const HOST = "chatpop.example";

let tokenCounter = 0;
/** A unique token per call, so the module-level replay guard never interferes across tests. */
function freshToken(): string {
  tokenCounter += 1;
  return `unit-token-${tokenCounter}-${crypto.randomUUID()}`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function siteverify(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () => jsonResponse(body, status));
}

function options(
  fetchFn: typeof fetch,
  overrides: Partial<VerifyTurnstileOptions> = {},
): VerifyTurnstileOptions {
  return {
    secret: SECRET,
    expectedHostname: HOST,
    expectedAction: TURNSTILE_ACTION,
    allowTestSecret: false,
    fetch: fetchFn,
    replayGuard: new TokenReplayGuard(),
    ...overrides,
  };
}

const PASS = { success: true, hostname: HOST, action: TURNSTILE_ACTION, "error-codes": [] };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("verifyTurnstile", () => {
  it("accepts a successful answer for this host and action", async () => {
    const fetchFn = siteverify(PASS);
    const token = freshToken();
    await expect(verifyTurnstile(token, options(fetchFn))).resolves.toEqual({ success: true });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(SITEVERIFY_URL);
    expect(init?.method).toBe("POST");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const form = init?.body as URLSearchParams;
    expect(form.get("secret")).toBe(SECRET);
    expect(form.get("response")).toBe(token);
    expect(form.get("idempotency_key")).toMatch(/^[0-9a-f-]{36}$/);
    // Privacy decision: the visitor's IP is never forwarded.
    expect(form.has("remoteip")).toBe(false);
  });

  it("rejects success:false", async () => {
    const fetchFn = siteverify({ success: false, "error-codes": ["invalid-input-response"] });
    await expect(verifyTurnstile(freshToken(), options(fetchFn))).resolves.toEqual({
      success: false,
      reason: "rejected",
    });
  });

  it("maps timeout-or-duplicate to a replay", async () => {
    const fetchFn = siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] });
    await expect(verifyTurnstile(freshToken(), options(fetchFn))).resolves.toEqual({
      success: false,
      reason: "replayed",
    });
  });

  it("rejects a token replayed within its lifetime without calling Siteverify again", async () => {
    const fetchFn = siteverify(PASS);
    const opts = options(fetchFn);
    const token = freshToken();
    await expect(verifyTurnstile(token, opts)).resolves.toEqual({ success: true });
    await expect(verifyTurnstile(token, opts)).resolves.toEqual({
      success: false,
      reason: "replayed",
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("guards replays by default (module-level guard)", async () => {
    const fetchFn = siteverify(PASS);
    const token = freshToken();
    const { replayGuard: _, ...opts } = options(fetchFn);
    await expect(verifyTurnstile(token, opts)).resolves.toEqual({ success: true });
    await expect(verifyTurnstile(token, opts)).resolves.toMatchObject({ reason: "replayed" });
  });

  it.each([
    ["another host", { ...PASS, hostname: "evil.example" }],
    ["no hostname", { success: true, action: TURNSTILE_ACTION }],
  ])("rejects a hostname mismatch (%s)", async (_, body) => {
    await expect(verifyTurnstile(freshToken(), options(siteverify(body)))).resolves.toEqual({
      success: false,
      reason: "hostname_mismatch",
    });
  });

  it.each([
    ["another action", { ...PASS, action: "login" }],
    ["no action", { success: true, hostname: HOST }],
  ])("rejects an action mismatch (%s)", async (_, body) => {
    await expect(verifyTurnstile(freshToken(), options(siteverify(body)))).resolves.toEqual({
      success: false,
      reason: "action_mismatch",
    });
  });

  it("fails closed on a network error, after one retry", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new TypeError("network down");
    });
    await expect(verifyTurnstile(freshToken(), options(fetchFn))).resolves.toEqual({
      success: false,
      reason: "unavailable",
    });
    expect(fetchFn).toHaveBeenCalledTimes(SITEVERIFY_ATTEMPTS);
  });

  it("fails closed when Siteverify does not answer in time", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchFn = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    await expect(
      verifyTurnstile(freshToken(), options(fetchFn, { timeoutMs: 10 })),
    ).resolves.toEqual({ success: false, reason: "unavailable" });
    expect(fetchFn).toHaveBeenCalledTimes(SITEVERIFY_ATTEMPTS);
  });

  it.each([
    ["a network error", () => Promise.reject(new TypeError("network down"))],
    ["HTTP 503", async () => jsonResponse(PASS, 503)],
    [
      "internal-error",
      async () => jsonResponse({ success: false, "error-codes": ["internal-error"] }),
    ],
  ])("retries once after %s with the same idempotency key", async (_, first) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(PASS));
    fetchFn.mockImplementationOnce(first);
    await expect(verifyTurnstile(freshToken(), options(fetchFn))).resolves.toEqual({
      success: true,
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const keys = fetchFn.mock.calls.map(([, init]) =>
      new URLSearchParams(init?.body as URLSearchParams | undefined).get("idempotency_key"),
    );
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it.each([500, 502])("fails closed on HTTP %i, after one retry", async (status) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchFn = siteverify(PASS, status);
    await expect(verifyTurnstile(freshToken(), options(fetchFn))).resolves.toEqual({
      success: false,
      reason: "unavailable",
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([400, 429])("fails closed on HTTP %i without retrying", async (status) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchFn = siteverify(PASS, status);
    await expect(verifyTurnstile(freshToken(), options(fetchFn))).resolves.toEqual({
      success: false,
      reason: "invalid_response",
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("does not retry a definite rejection", async () => {
    const fetchFn = siteverify({ success: false, "error-codes": ["invalid-input-response"] });
    await verifyTurnstile(freshToken(), options(fetchFn));
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["non-JSON", () => new Response("<html>oops</html>", { status: 200 })],
    ["a JSON string", () => jsonResponse("success")],
    ["success as a string", () => jsonResponse({ ...PASS, success: "true" })],
    ["no success field", () => jsonResponse({ hostname: HOST, action: TURNSTILE_ACTION })],
  ])("fails closed on a malformed answer (%s)", async (_, make) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchFn = vi.fn<typeof fetch>(async () => make());
    await expect(verifyTurnstile(freshToken(), options(fetchFn))).resolves.toEqual({
      success: false,
      reason: "invalid_response",
    });
  });

  it("logs only fixed categories, never the token or the secret", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const token = freshToken();
    await verifyTurnstile(
      token,
      options(siteverify({ success: false, "error-codes": ["invalid-input-secret", token] })),
    );
    await verifyTurnstile(
      freshToken(),
      options(
        vi.fn<typeof fetch>(async () => {
          throw new Error(`boom ${SECRET}`);
        }),
      ),
    );
    const logged = warn.mock.calls.map((args) => args.join(" ")).join("\n");
    expect(logged).toContain("invalid-input-secret");
    expect(logged).toContain("unavailable");
    expect(logged).not.toContain(token);
    expect(logged).not.toContain(SECRET);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])("refuses a %s secret before any network call", async (_, secret) => {
    const fetchFn = siteverify(PASS);
    await expect(verifyTurnstile(freshToken(), options(fetchFn, { secret }))).rejects.toThrow(
      TurnstileSecretError,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each(Object.values(TURNSTILE_TEST_SECRET_KEYS))(
    "refuses the test secret %s unless test keys are allowed (production guard)",
    async (secret) => {
      const fetchFn = siteverify(PASS);
      await expect(verifyTurnstile(freshToken(), options(fetchFn, { secret }))).rejects.toThrow(
        TurnstileSecretError,
      );
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );

  it("accepts the test secret's fixed answer (example.com, no action) in local development", async () => {
    // Siteverify answers test secrets with hostname "example.com" and no action/cdata.
    const fetchFn = siteverify({ success: true, hostname: "example.com", "error-codes": [] });
    await expect(
      verifyTurnstile(
        TURNSTILE_DUMMY_TOKEN,
        options(fetchFn, { secret: TURNSTILE_TEST_SECRET_KEYS.pass, allowTestSecret: true }),
      ),
    ).resolves.toEqual({ success: true });
  });

  it("lets the constant dummy token through repeatedly with a test secret (local development)", async () => {
    const fetchFn = siteverify({ success: true, hostname: "example.com" });
    const opts = options(fetchFn, {
      secret: TURNSTILE_TEST_SECRET_KEYS.pass,
      allowTestSecret: true,
    });
    await expect(verifyTurnstile(TURNSTILE_DUMMY_TOKEN, opts)).resolves.toEqual({ success: true });
    await expect(verifyTurnstile(TURNSTILE_DUMMY_TOKEN, opts)).resolves.toEqual({ success: true });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("still fails closed for a test secret's rejection in local development", async () => {
    const fetchFn = siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] });
    await expect(
      verifyTurnstile(
        TURNSTILE_DUMMY_TOKEN,
        options(fetchFn, { secret: TURNSTILE_TEST_SECRET_KEYS.spent, allowTestSecret: true }),
      ),
    ).resolves.toEqual({ success: false, reason: "replayed" });
  });
});

describe("resolveVerifyHuman", () => {
  it("expects the request's own hostname and the start action", async () => {
    const fetchFn = siteverify({ ...PASS, hostname: "chatpop.example" });
    const verify = resolveVerifyHuman("https://chatpop.example/api/session", SECRET, {
      fetch: fetchFn,
    });
    await expect(verify(freshToken())).resolves.toEqual({ success: true });

    const other = resolveVerifyHuman("https://other.example/api/session", SECRET, {
      fetch: fetchFn,
    });
    await expect(other(freshToken())).resolves.toMatchObject({ reason: "hostname_mismatch" });
  });

  it("allows test secrets on loopback in this (development) build only", async () => {
    // Vitest compiles with import.meta.env.DEV = true, like `vite dev`; the production build is covered
    // by tests/integration/routing/turnstile-build.test.ts.
    expect(import.meta.env.DEV).toBe(true);
    const fetchFn = siteverify({ success: true, hostname: "example.com" });
    const local = resolveVerifyHuman(
      "http://localhost:5173/api/session",
      TURNSTILE_TEST_SECRET_KEYS.pass,
      { fetch: fetchFn },
    );
    await expect(local(TURNSTILE_DUMMY_TOKEN)).resolves.toEqual({ success: true });

    const remote = resolveVerifyHuman(
      "https://chatpop.example/api/session",
      TURNSTILE_TEST_SECRET_KEYS.pass,
      { fetch: fetchFn },
    );
    await expect(remote(freshToken())).rejects.toThrow(TurnstileSecretError);
  });
});

describe("TokenReplayGuard", () => {
  it("forgets a token after its lifetime", async () => {
    const guard = new TokenReplayGuard(10, 1_000);
    expect(await guard.claim("t", 0)).toBe(true);
    expect(await guard.claim("t", 999)).toBe(false);
    expect(await guard.claim("t", 1_000)).toBe(true);
  });

  it("stays bounded, dropping the oldest entries", async () => {
    const guard = new TokenReplayGuard(3, 60_000);
    for (const token of ["a", "b", "c", "d", "e"]) await guard.claim(token, 0);
    expect(guard.size).toBeLessThanOrEqual(3);
    expect(await guard.claim("e", 1)).toBe(false);
  });
});

describe("isTurnstileTestKey", () => {
  it("recognises every published test key", () => {
    for (const key of [
      ...Object.values(TURNSTILE_TEST_SITE_KEYS),
      ...Object.values(TURNSTILE_TEST_SECRET_KEYS),
    ]) {
      expect(isTurnstileTestKey(key)).toBe(true);
    }
  });

  it("does not flag real-looking keys", () => {
    expect(isTurnstileTestKey("0x4AAAAAAABkMYinukE8nzY")).toBe(false);
    expect(isTurnstileTestKey(SECRET)).toBe(false);
  });
});
