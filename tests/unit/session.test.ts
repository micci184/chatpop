import { describe, expect, it } from "vitest";
import { LIMITS } from "../../src/config/limits";
import { errorCategory } from "../../src/server/app";
import {
  isDevelopmentStubEnabled,
  rejectUntilTurnstileIsImplemented,
  resolveVerifyHuman,
} from "../../src/server/security/human-verification";
import { isAllowedOrigin } from "../../src/server/security/origin";
import {
  readSessionCookie,
  SESSION_COOKIE_NAME,
  serializeSessionCookie,
} from "../../src/server/session/cookie";
import {
  createSessionToken,
  SessionSecretError,
  verifySessionToken,
} from "../../src/server/session/token";

const SECRET = "unit-test-session-secret-0123456789abcdef";
const OTHER_SECRET = "another-unit-test-secret-0123456789abcdef";
const TTL = LIMITS.sessionTtlMs;
const NOW = 1_800_000_000_000;

/** Replace the character at `index` with a different base64url character. */
function flipChar(text: string, index: number): string {
  const at = index < 0 ? text.length + index : index;
  const replacement = text[at] === "A" ? "B" : "A";
  return text.slice(0, at) + replacement + text.slice(at + 1);
}

describe("session tokens", () => {
  it("issues an unguessable token that verifies until it expires", async () => {
    const { token, session } = await createSessionToken(SECRET, NOW, TTL);
    expect(token).toMatch(/^v1\.[A-Za-z0-9_-]{43}\.\d+\.[A-Za-z0-9_-]{43}$/);
    expect(session.expiresAt).toBe(NOW + TTL);
    expect(token.split(".")[1]).toBe(session.sessionId);

    await expect(verifySessionToken(SECRET, token, NOW, TTL)).resolves.toEqual(session);
    await expect(verifySessionToken(SECRET, token, NOW + TTL - 1, TTL)).resolves.toEqual(session);
  });

  it("generates a fresh session id every time", async () => {
    const ids = new Set<string>();
    for (let i = 0; i < 50; i++)
      ids.add((await createSessionToken(SECRET, NOW, TTL)).session.sessionId);
    expect(ids.size).toBe(50);
  });

  it("rejects expired tokens", async () => {
    const { token } = await createSessionToken(SECRET, NOW, TTL);
    await expect(verifySessionToken(SECRET, token, NOW + TTL, TTL)).resolves.toBeNull();
    await expect(verifySessionToken(SECRET, token, NOW + TTL + 60_000, TTL)).resolves.toBeNull();
  });

  it("rejects tokens that claim to live longer than the TTL", async () => {
    const { token } = await createSessionToken(SECRET, NOW, TTL * 2);
    await expect(verifySessionToken(SECRET, token, NOW, TTL)).resolves.toBeNull();
  });

  it("rejects tampered tokens", async () => {
    const { token } = await createSessionToken(SECRET, NOW, TTL);
    const [version, sessionId = "", expiresAt = "", tag = ""] = token.split(".");
    const tampered = [
      [version, flipChar(sessionId, 0), expiresAt, tag],
      [version, sessionId, String(Number(expiresAt) - 1), tag],
      [version, sessionId, expiresAt, flipChar(tag, 0)],
      [version, sessionId, expiresAt, flipChar(tag, -1)],
    ].map((parts) => parts.join("."));
    for (const candidate of tampered) {
      await expect(verifySessionToken(SECRET, candidate, NOW, TTL)).resolves.toBeNull();
    }
  });

  it("rejects tokens signed with another secret", async () => {
    const { token } = await createSessionToken(OTHER_SECRET, NOW, TTL);
    await expect(verifySessionToken(SECRET, token, NOW, TTL)).resolves.toBeNull();
  });

  it.each([
    "",
    "garbage",
    "v1",
    "v1...",
    "v2.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.1800000000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "v1.AAAA.1800000000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "v1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.-1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "v1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.01.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "v1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.1800000000000.AAAA+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "v1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.1800000000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.x",
    " v1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.1800000000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  ])("rejects malformed token %j", async (token) => {
    await expect(verifySessionToken(SECRET, token, NOW, TTL)).resolves.toBeNull();
  });

  it.each([undefined, "", "too-short"])(
    "fails closed on an unusable secret (%j)",
    async (secret) => {
      await expect(createSessionToken(secret, NOW, TTL)).rejects.toBeInstanceOf(SessionSecretError);
      await expect(verifySessionToken(secret, "garbage", NOW, TTL)).rejects.toBeInstanceOf(
        SessionSecretError,
      );
    },
  );
});

describe("session cookie", () => {
  it("is host-only, secure, HttpOnly, SameSite=Strict and lives for the session TTL", () => {
    const header = serializeSessionCookie("v1.token");
    expect(header).toBe(
      `__Host-chatpop_session=v1.token; Max-Age=${TTL / 1000}; Path=/; Secure; HttpOnly; SameSite=Strict`,
    );
    expect(header).not.toMatch(/Domain=/i);
  });

  it("reads the cookie value among others", () => {
    expect(readSessionCookie(`a=1; ${SESSION_COOKIE_NAME}=v1.x ; b=2`)).toBe("v1.x");
  });

  it("finds the cookie in a second Cookie header (joined with a comma)", () => {
    expect(readSessionCookie(`a=1, ${SESSION_COOKIE_NAME}=v1.x`)).toBe("v1.x");
  });

  it.each([
    null,
    "",
    "a=1",
    `${SESSION_COOKIE_NAME}=`,
    `chatpop_session=v1.x`,
    `${SESSION_COOKIE_NAME}=v1.a; ${SESSION_COOKIE_NAME}=v1.b`,
    `${SESSION_COOKIE_NAME}=v1.a, ${SESSION_COOKIE_NAME}=v1.b`,
  ])("returns null for %j", (header) => {
    expect(readSessionCookie(header)).toBeNull();
  });
});

describe("Origin allow list", () => {
  const post = (origin?: string) =>
    new Request("https://chatpop.example/api/session", {
      method: "POST",
      headers: origin === undefined ? {} : { Origin: origin },
    });

  it("accepts the request's own origin", () => {
    expect(isAllowedOrigin(post("https://chatpop.example"))).toBe(true);
  });

  it.each([
    undefined,
    "",
    "null",
    "https://evil.example",
    "http://chatpop.example",
    "https://chatpop.example:8443",
    "https://sub.chatpop.example",
    "https://chatpop.example.evil.example",
    "https://chatpop.example/",
  ])("rejects Origin %j", (origin) => {
    expect(isAllowedOrigin(post(origin))).toBe(false);
  });
});

describe("human verification", () => {
  const LOOPBACK = [
    "http://localhost:5173/api/session",
    "http://app.localhost/api/session",
    "http://127.0.0.1:8787/api/session",
    "http://[::1]:8787/api/session",
  ];

  it("allows the development stub only in a development build on a loopback host", () => {
    for (const url of LOOPBACK) {
      expect(isDevelopmentStubEnabled(true, url)).toBe(true);
      expect(isDevelopmentStubEnabled(false, url)).toBe(false);
    }
  });

  it.each([
    "https://chatpop.example/api/session",
    "https://localhost.evil.example/api/session",
    "https://chatpop.workers.dev/api/session",
    "http://127.0.0.2/api/session",
    "http://10.0.0.1/api/session",
  ])("never uses the stub on non-loopback host %s", (url) => {
    expect(isDevelopmentStubEnabled(true, url)).toBe(false);
    expect(resolveVerifyHuman(url)).toBe(rejectUntilTurnstileIsImplemented);
  });

  it("uses the stub on loopback hosts in this (development) build", async () => {
    // Vitest compiles with import.meta.env.DEV = true, like `vite dev`; the production build is
    // covered by tests/integration/routing/dev-stub.test.ts.
    expect(import.meta.env.DEV).toBe(true);
    for (const url of LOOPBACK) {
      const verify = resolveVerifyHuman(url);
      expect(verify).not.toBe(rejectUntilTurnstileIsImplemented);
      await expect(verify("any-token")).resolves.toBe(true);
      await expect(verify("")).resolves.toBe(false);
    }
  });

  it("rejects every token until Turnstile is implemented (I-19)", async () => {
    await expect(rejectUntilTurnstileIsImplemented("any-token")).resolves.toBe(false);
  });
});

describe("error logging", () => {
  it("logs only a safe category, never the message", () => {
    expect(errorCategory(new SessionSecretError())).toBe("session_secret_misconfigured");
    expect(errorCategory(new TypeError("cookie=v1.secret"))).toBe("TypeError");
    const odd = new Error("x");
    odd.name = "name with cookie=v1.secret";
    expect(errorCategory(odd)).toBe("unknown");
    expect(errorCategory("cookie=v1.secret")).toBe("unknown");
  });
});
