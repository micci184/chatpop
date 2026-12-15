import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PASSPORT } from "../../../src/config/passport";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { BackupStore } from "../../../src/server/passport/backup-store";
import { PASSPORT_COOKIE_NAME } from "../../../src/server/passport/cookie";
import { credentialHash } from "../../../src/server/passport/credentials";
import { signStamp, verifyStamp } from "../../../src/server/passport/stamp";
import { resetPassportStopLogForTests } from "../../../src/server/passport/switch";
import type { CountryCode } from "../../../src/shared/geo";
import {
  formatRecoveryPhrase,
  RECOVERY_PHRASE_LENGTH,
  stampCountry,
} from "../../../src/shared/passport";
import {
  HttpErrorBodySchema,
  PassportPhraseResponseSchema,
  PassportStateResponseSchema,
} from "../../../src/shared/schemas";
import { TURNSTILE_TEST_SECRET_KEYS } from "../../../src/shared/turnstile";

// The Passport backup API (PASS-03) against the local D1 of this test file, through the real Worker:
// every route, who may read / change / delete what, concurrent merges, reissue, delete then stale sync,
// expiry and purge, the caps, Turnstile, the stop switches, D1 failures and the log lines.

const STAMP_KEY = "integration-test-passport-stamp-key-0123456789";
const OLD_STAMP_KEY = "integration-test-previous-stamp-key-0123456789";
const OTHER_KEY = "integration-test-unrelated-stamp-key-0123456789";
const BASE = "http://localhost:5173";
const DB = (env as unknown as { PASSPORT_DB: D1Database }).PASSPORT_DB;

function bindings(overrides: Partial<Record<string, unknown>> = {}): AppBindings {
  return {
    ...env,
    SESSION_SECRET: "integration-test-session-secret-0123456789",
    TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEYS.pass,
    PASSPORT_STAMP_SECRET: STAMP_KEY,
    PASSPORT_STOP: "off",
    ...overrides,
  } as unknown as AppBindings;
}

let siteverify: ReturnType<typeof vi.fn<typeof fetch>>;
let logs: string[];

beforeEach(() => {
  siteverify = vi.fn<typeof fetch>(async () =>
    Response.json({ success: true, hostname: "example.com", "error-codes": [] }),
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(siteverify);
  logs = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
  }
  resetPassportStopLogForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function call(request: Request, b: AppBindings = bindings()): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, b, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

interface CallOptions {
  method?: string;
  body?: unknown;
  cookie?: string | null | undefined;
  origin?: string | null;
  contentType?: string;
  headers?: Record<string, string>;
  bindings?: AppBindings;
}

function request(path: string, options: CallOptions = {}): Request {
  const method = options.method ?? "GET";
  const headers = new Headers(options.headers);
  const origin = options.origin === undefined ? (method === "GET" ? null : BASE) : options.origin;
  if (origin !== null) headers.set("Origin", origin);
  if (options.cookie) headers.set("Cookie", `${PASSPORT_COOKIE_NAME}=${options.cookie}`);
  let body: string | undefined;
  if (options.body !== undefined) {
    headers.set("Content-Type", options.contentType ?? "application/json");
    body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }
  return new Request(`${BASE}/api/passport${path}`, {
    method,
    headers,
    ...(body !== undefined && { body }),
  });
}

function api(path: string, options: CallOptions = {}): Promise<Response> {
  return call(request(path, options), options.bindings);
}

function cookieOf(res: Response): string | null {
  const header = res.headers.get("Set-Cookie");
  const match = header?.match(new RegExp(`^${PASSPORT_COOKIE_NAME}=([^;]*);`));
  return match?.[1] || null;
}

async function errorOf(res: Response): Promise<string> {
  return HttpErrorBodySchema.parse(await res.json()).error;
}

const turnstileToken = () => `token-${crypto.randomUUID()}`;

function stamp(country: CountryCode, key = STAMP_KEY): Promise<string> {
  return signStamp(key, country, Date.now());
}

async function countriesOf(stamps: readonly string[]): Promise<string[]> {
  for (const s of stamps) expect(await verifyStamp([STAMP_KEY], s)).not.toBeNull();
  return stamps.map((s) => stampCountry(s) as string);
}

/** Turn a backup on with these stamps; returns the phrase and the device's cookie. */
async function enable(countries: CountryCode[], nickname?: string) {
  const res = await api("", {
    method: "POST",
    body: {
      turnstileToken: turnstileToken(),
      stamps: await Promise.all(countries.map((c) => stamp(c))),
      ...(nickname !== undefined && { nickname }),
    },
  });
  expect(res.status).toBe(201);
  const body = PassportPhraseResponseSchema.parse(await res.json());
  const cookie = cookieOf(res);
  expect(cookie).not.toBeNull();
  return { phrase: body.phrase, cookie: cookie as string, passport: body.passport };
}

async function restore(phrase: string, countries: CountryCode[] = []) {
  return api("/restore", {
    method: "POST",
    body: {
      turnstileToken: turnstileToken(),
      phrase,
      stamps: await Promise.all(countries.map((c) => stamp(c))),
    },
  });
}

async function rowCount(table: string): Promise<number> {
  const row = await DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n ?? 0;
}

describe("enable backup (POST /api/passport)", () => {
  it("stores only the verified countries and the nickname, returns the phrase once, sets the cookie", async () => {
    const forged = (await stamp("FR", OTHER_KEY)) as string;
    const res = await api("", {
      method: "POST",
      body: {
        turnstileToken: turnstileToken(),
        stamps: [await stamp("JP"), await stamp("BR"), forged, await stamp("JP")],
        nickname: "Mika",
      },
    });
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const setCookie = res.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toMatch(
      new RegExp(
        `^${PASSPORT_COOKIE_NAME}=[A-Za-z0-9_-]{43}; Max-Age=${PASSPORT.backup.syncTokenTtlMs / 1000}; Path=/; Secure; HttpOnly; SameSite=Strict$`,
      ),
    );
    const body = PassportPhraseResponseSchema.parse(await res.json());
    expect(body.phrase).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(body.phrase).toHaveLength(RECOVERY_PHRASE_LENGTH);
    expect(body.passport.nickname).toBe("Mika");
    expect(await countriesOf(body.passport.stamps)).toEqual(["BR", "JP"]);

    // Stored: hashes, never the phrase, the token or a stamp.
    const row = await DB.prepare("SELECT * FROM passports WHERE recovery_hash = ?1")
      .bind(await credentialHash(body.phrase))
      .first<Record<string, unknown>>();
    expect(row).toMatchObject({ display_name: "Mika", country_codes: '["BR","JP"]' });
    const dump = JSON.stringify(
      (await DB.prepare("SELECT * FROM passports").all()).results.concat(
        (await DB.prepare("SELECT * FROM passport_sessions").all()).results,
      ),
    );
    expect(dump).not.toContain(body.phrase);
    expect(dump).not.toContain(cookieOf(res) as string);
    expect(dump).not.toContain("p1.");
    // Turnstile was asked with the Passport action's token.
    expect(siteverify).toHaveBeenCalledOnce();
  });

  it("refuses a failed human check, a cross-site request, a non-JSON or oversized body", async () => {
    siteverify.mockImplementation(async () =>
      Response.json({ success: false, "error-codes": ["invalid-input-response"] }),
    );
    const before = await rowCount("passports");
    const refused = await api("", {
      method: "POST",
      body: { turnstileToken: turnstileToken(), stamps: [] },
    });
    expect(refused.status).toBe(403);
    expect(await errorOf(refused)).toBe("turnstile_failed");

    const crossSite = await api("", {
      method: "POST",
      origin: "https://evil.example",
      body: { turnstileToken: turnstileToken(), stamps: [] },
    });
    expect(crossSite.status).toBe(403);
    expect(await errorOf(crossSite)).toBe("forbidden_origin");
    const noOrigin = await api("", {
      method: "POST",
      origin: null,
      body: { turnstileToken: turnstileToken(), stamps: [] },
    });
    expect(noOrigin.status).toBe(403);

    const text = await api("", {
      method: "POST",
      contentType: "text/plain",
      body: JSON.stringify({ turnstileToken: turnstileToken(), stamps: [] }),
    });
    expect(text.status).toBe(415);
    const huge = await api("", { method: "POST", body: "x".repeat(40 * 1024) });
    expect(huge.status).toBe(400);
    const unknownField = await api("", {
      method: "POST",
      body: { turnstileToken: turnstileToken(), stamps: [], id: "x" },
    });
    expect(unknownField.status).toBe(400);
    expect(await rowCount("passports")).toBe(before);
  });
});

describe("sync (GET / PATCH /api/passport)", () => {
  it("reads and merges with the cookie only; nothing without it or with another device's", async () => {
    const a = await enable(["JP"], "Aki");
    const b = await enable(["US"]);

    const read = await api("", { cookie: a.cookie });
    expect(read.status).toBe(200);
    const state = PassportStateResponseSchema.parse(await read.json()).passport;
    expect(state.nickname).toBe("Aki");
    expect(await countriesOf(state.stamps)).toEqual(["JP"]);

    // B's cookie only ever reaches B's backup.
    const other = PassportStateResponseSchema.parse(
      await (await api("", { cookie: b.cookie })).json(),
    );
    expect(await countriesOf(other.passport.stamps)).toEqual(["US"]);

    for (const cookie of [null, "garbage", "A".repeat(43)]) {
      const res = await api("", { cookie });
      expect(res.status).toBe(401);
      expect(await errorOf(res)).toBe("passport_signed_out");
      expect(res.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);
      const patch = await api("", { method: "PATCH", cookie, body: { nickname: "x" } });
      expect(patch.status).toBe(401);
      const del = await api("", { method: "DELETE", cookie });
      expect(del.status).toBe(401);
    }
    // A query string is not an id: there is no way to name a backup.
    const query = await call(new Request(`${BASE}/api/passport?id=1`));
    expect(query.status).toBe(401);
  });

  it("merges stamps idempotently and sets / clears the nickname by last write", async () => {
    const a = await enable(["JP"]);
    const before = await DB.prepare("SELECT updated_at FROM passports WHERE recovery_hash = ?1")
      .bind(await credentialHash(a.phrase))
      .first<{ updated_at: number }>();

    const merged = await api("", {
      method: "PATCH",
      cookie: a.cookie,
      body: { stamps: [await stamp("KR"), await stamp("JP"), await stamp("FR", OTHER_KEY)] },
    });
    expect(merged.status).toBe(200);
    const state = PassportStateResponseSchema.parse(await merged.json()).passport;
    expect(await countriesOf(state.stamps)).toEqual(["JP", "KR"]);

    // A repeated or duplicate upload writes nothing.
    const hash = await credentialHash(a.phrase);
    const snapshot = await DB.prepare(
      "SELECT updated_at, country_codes FROM passports WHERE recovery_hash = ?1",
    )
      .bind(hash)
      .first<{ updated_at: number; country_codes: string }>();
    expect(snapshot?.updated_at).toBeGreaterThanOrEqual(before?.updated_at ?? 0);
    vi.spyOn(Date, "now").mockReturnValue((snapshot?.updated_at ?? 0) + 60_000);
    const again = await api("", {
      method: "PATCH",
      cookie: a.cookie,
      body: { stamps: [await signStamp(STAMP_KEY, "KR", 1), await signStamp(STAMP_KEY, "JP", 1)] },
    });
    expect(again.status).toBe(200);
    const unchanged = await DB.prepare(
      "SELECT updated_at, country_codes FROM passports WHERE recovery_hash = ?1",
    )
      .bind(hash)
      .first<{ updated_at: number; country_codes: string }>();
    expect(unchanged).toEqual(snapshot);

    const named = await api("", { method: "PATCH", cookie: a.cookie, body: { nickname: "Ren" } });
    expect(PassportStateResponseSchema.parse(await named.json()).passport.nickname).toBe("Ren");
    const cleared = await api("", { method: "PATCH", cookie: a.cookie, body: { nickname: null } });
    expect(PassportStateResponseSchema.parse(await cleared.json()).passport.nickname).toBeNull();

    for (const body of [{}, { nickname: " padded" }, { stamps: ["not-a-stamp"] }, { id: "x" }]) {
      const res = await api("", { method: "PATCH", cookie: a.cookie, body });
      expect(res.status).toBe(400);
    }
  });

  it("loses no stamp when two devices merge at the same time", async () => {
    const a = await enable([]);
    const restored = await restore(a.phrase);
    const second = cookieOf(restored) as string;
    const countries: CountryCode[] = ["DE", "FR", "IT", "ES", "PT", "NL", "BE", "AT"];
    await Promise.all(
      countries.map(async (country, i) =>
        api("", {
          method: "PATCH",
          cookie: i % 2 === 0 ? a.cookie : second,
          body: { stamps: [await stamp(country)] },
        }),
      ),
    );
    const state = PassportStateResponseSchema.parse(
      await (await api("", { cookie: a.cookie })).json(),
    );
    expect(await countriesOf(state.passport.stamps)).toEqual([...countries].sort());
  });

  it("refuses GET when the browser says it is cross-site, and other methods without the origin", async () => {
    const a = await enable(["JP"]);
    const crossSite = await api("", {
      cookie: a.cookie,
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
    const sameSite = await api("", {
      cookie: a.cookie,
      headers: { "Sec-Fetch-Site": "same-site" },
    });
    expect(sameSite.status).toBe(403);
    const sameOrigin = await api("", {
      cookie: a.cookie,
      headers: { "Sec-Fetch-Site": "same-origin" },
    });
    expect(sameOrigin.status).toBe(200);
    for (const method of ["PATCH", "DELETE"]) {
      const res = await api("", {
        method,
        origin: null,
        cookie: a.cookie,
        body: { nickname: "x" },
      });
      expect(res.status).toBe(403);
    }
    expect((await api("", { cookie: a.cookie })).status).toBe(200);
  });

  it("renews a token past half its lifetime, and refuses an expired one", async () => {
    const start = Date.now();
    const a = await enable(["JP"]);
    vi.spyOn(Date, "now").mockReturnValue(start + PASSPORT.backup.syncTokenTtlMs * 0.4);
    expect((await api("", { cookie: a.cookie })).headers.get("Set-Cookie")).toBeNull();
    vi.spyOn(Date, "now").mockReturnValue(start + PASSPORT.backup.syncTokenTtlMs * 0.6);
    const renewed = await api("", { cookie: a.cookie });
    expect(renewed.status).toBe(200);
    expect(cookieOf(renewed)).toBe(a.cookie);
    vi.spyOn(Date, "now").mockReturnValue(start + PASSPORT.backup.syncTokenTtlMs * 1.5);
    expect((await api("", { cookie: a.cookie })).status).toBe(200);
    vi.spyOn(Date, "now").mockReturnValue(start + PASSPORT.backup.syncTokenTtlMs * 2.7);
    expect((await api("", { cookie: a.cookie })).status).toBe(401);
  });

  it("accepts stamps signed with the previous key during a rotation", async () => {
    const a = await enable([]);
    const res = await api("", {
      method: "PATCH",
      cookie: a.cookie,
      body: { stamps: [await stamp("CA", OLD_STAMP_KEY), await stamp("MX", OTHER_KEY)] },
      bindings: bindings({ PASSPORT_STAMP_SECRET_PREVIOUS: OLD_STAMP_KEY }),
    });
    const state = PassportStateResponseSchema.parse(await res.json()).passport;
    expect(await countriesOf(state.stamps)).toEqual(["CA"]);
  });
});

describe("restore (POST /api/passport/restore)", () => {
  it("signs a clean device in with the phrase as typed and merges its stamps; the server's nickname wins", async () => {
    const a = await enable(["JP"], "Aki");
    const typed = formatRecoveryPhrase(a.phrase).toLowerCase().replaceAll("-", " - ");
    const res = await restore(typed, ["NZ"]);
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);
    expect(cookie).not.toBeNull();
    expect(cookie).not.toBe(a.cookie);
    const state = PassportStateResponseSchema.parse(await res.json()).passport;
    expect(state.nickname).toBe("Aki");
    expect(await countriesOf(state.stamps)).toEqual(["JP", "NZ"]);
    // Both devices now see the same backup.
    const first = PassportStateResponseSchema.parse(
      await (await api("", { cookie: a.cookie })).json(),
    );
    expect(await countriesOf(first.passport.stamps)).toEqual(["JP", "NZ"]);
  });

  it("answers every wrong phrase the same way and writes nothing", async () => {
    const before = await rowCount("passport_sessions");
    const wrong = "0".repeat(RECOVERY_PHRASE_LENGTH);
    const bodies: string[] = [];
    for (const phrase of [wrong, "too-short", "U".repeat(RECOVERY_PHRASE_LENGTH)]) {
      const res = await restore(phrase, ["JP"]);
      expect(res.status).toBe(403);
      expect(res.headers.get("Set-Cookie")).toBeNull();
      bodies.push(await res.text());
    }
    expect(new Set(bodies)).toEqual(new Set([JSON.stringify({ error: "recovery_failed" })]));
    expect(await rowCount("passport_sessions")).toBe(before);
  });

  it("keeps at most maxDevices signed-in devices, replacing the oldest", async () => {
    const a = await enable(["JP"]);
    const cookies = [a.cookie];
    for (let i = 0; i < PASSPORT.backup.maxDevices; i++) {
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_000);
      cookies.push(cookieOf(await restore(a.phrase)) as string);
    }
    vi.restoreAllMocks();
    expect((await api("", { cookie: cookies[0] })).status).toBe(401);
    for (const cookie of cookies.slice(1)) {
      expect((await api("", { cookie })).status).toBe(200);
    }
  });
});

describe("reissue, sign out and delete", () => {
  it("reissue invalidates the old phrase and every other device", async () => {
    const a = await enable(["JP"]);
    const other = cookieOf(await restore(a.phrase)) as string;
    const res = await api("/recovery", { method: "POST", cookie: a.cookie });
    expect(res.status).toBe(200);
    const { phrase } = PassportPhraseResponseSchema.parse(await res.json());
    expect(phrase).not.toBe(a.phrase);
    expect((await api("", { cookie: other })).status).toBe(401);
    expect((await api("", { cookie: a.cookie })).status).toBe(200);
    expect((await restore(a.phrase)).status).toBe(403);
    expect((await restore(phrase)).status).toBe(200);
    expect(
      (await api("/recovery", { method: "POST", origin: "https://evil.example", cookie: a.cookie }))
        .status,
    ).toBe(403);
  });

  it("sign-out ends this device only; the backup stays", async () => {
    const a = await enable(["JP"]);
    const res = await api("/session", { method: "DELETE", cookie: a.cookie });
    expect(res.status).toBe(204);
    expect(res.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);
    expect((await api("", { cookie: a.cookie })).status).toBe(401);
    expect((await restore(a.phrase)).status).toBe(200);
    // Signing out twice is harmless.
    expect((await api("/session", { method: "DELETE", cookie: a.cookie })).status).toBe(204);
  });

  it("delete removes the backup and every credential; a stale device cannot bring it back", async () => {
    const a = await enable(["JP"], "Aki");
    const other = cookieOf(await restore(a.phrase)) as string;
    const hash = await credentialHash(a.phrase);
    const res = await api("", { method: "DELETE", cookie: a.cookie });
    expect(res.status).toBe(204);
    expect(
      await DB.prepare("SELECT count(*) AS n FROM passports WHERE recovery_hash = ?1")
        .bind(hash)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });
    const before = await rowCount("passports");
    const stale = await api("", {
      method: "PATCH",
      cookie: other,
      body: { stamps: [await stamp("FR")], nickname: "Aki" },
    });
    expect(stale.status).toBe(401);
    expect((await api("", { cookie: a.cookie })).status).toBe(401);
    expect((await restore(a.phrase, ["FR"])).status).toBe(403);
    expect(await rowCount("passports")).toBe(before);
  });
});

describe("caps and purge (BackupStore)", () => {
  const limits = { ...PASSPORT.backup };

  it("refuses a new backup once the global cap is reached", async () => {
    const count = await DB.prepare("SELECT n FROM passport_count").first<{ n: number }>();
    expect(count?.n).toBe(await rowCount("passports"));
    const capped = new BackupStore(DB, { ...limits, maxPassports: (count?.n ?? 0) + 1 });
    expect(await capped.create(["JP"], null, Date.now())).not.toBeNull();
    expect(await capped.create(["JP"], null, Date.now())).toBeNull();
    expect(await rowCount("passports")).toBe((count?.n ?? 0) + 1);
  });

  it("answers capacity_reached through the API and logs a fixed category", async () => {
    const n = await rowCount("passports");
    const spy = vi.spyOn(BackupStore.prototype, "create").mockResolvedValue(null);
    const res = await api("", {
      method: "POST",
      body: { turnstileToken: turnstileToken(), stamps: [] },
    });
    expect(res.status).toBe(503);
    expect(await errorOf(res)).toBe("capacity_reached");
    expect(logs).toContain(
      JSON.stringify({ event: "passport_capacity_reached", category: "global_cap" }),
    );
    spy.mockRestore();
    expect(await rowCount("passports")).toBe(n);
  });

  it("purges expired tokens and backups unused past retention, in bounded steps", async () => {
    const small = new BackupStore(DB, { ...limits, purgeBatch: 2 });
    const t0 = 1_000_000;
    const created = [];
    for (let i = 0; i < 3; i++) created.push(await small.create(["JP"], null, t0 + i));
    const later = t0 + limits.retentionMs + 10;
    const before = await rowCount("passports");
    await small.purge(later);
    expect(await rowCount("passports")).toBe(before - 2);
    await small.purge(later);
    expect(await rowCount("passports")).toBe(before - 3);
    const live = await small.create(["US"], null, later);
    // The live one and its token stay.
    expect(await small.authenticate(live?.token ?? null, later)).not.toBeNull();
    for (const c of created) expect(await small.authenticate(c?.token ?? null, later)).toBeNull();
    expect(
      await DB.prepare("SELECT count(*) AS n FROM passport_sessions WHERE expires_at <= ?1")
        .bind(later)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });
  });
});

describe("switches and failures", () => {
  /** A D1 binding that fails the test if touched, or fails every call. */
  function brokenDb(touched: string[]): D1Database {
    return new Proxy({} as D1Database, {
      get(_target, prop) {
        touched.push(String(prop));
        return () => {
          throw new Error("D1 down");
        };
      },
    });
  }

  it("answers 503 without touching D1 while Passport or the service is stopped", async () => {
    for (const overrides of [
      { PASSPORT_STOP: "on" },
      { PASSPORT_STOP: "maybe" },
      { EMERGENCY_STOP: "on" },
    ]) {
      const touched: string[] = [];
      const b = bindings({ ...overrides, PASSPORT_DB: brokenDb(touched) });
      for (const [path, method] of [
        ["", "GET"],
        ["", "POST"],
        ["/restore", "POST"],
        ["", "DELETE"],
      ]) {
        const res = await api(path as string, {
          method: method as string,
          cookie: "A".repeat(43),
          ...(method === "POST" && { body: { turnstileToken: turnstileToken(), stamps: [] } }),
          bindings: b,
        });
        expect(res.status).toBe(503);
        expect(await errorOf(res)).toBe("service_unavailable");
        expect(res.headers.get("Cache-Control")).toBe("no-store");
      }
      expect(touched).toEqual([]);
    }
    expect(siteverify).not.toHaveBeenCalled();
  });

  it("answers 503 when D1 fails or the stamp key is missing, and logs only a category", async () => {
    const touched: string[] = [];
    const down = await api("", {
      cookie: "A".repeat(43),
      bindings: bindings({ PASSPORT_DB: brokenDb(touched) }),
    });
    expect(down.status).toBe(503);
    expect(await errorOf(down)).toBe("service_unavailable");
    expect(touched.length).toBeGreaterThan(0);

    const noKey = await api("", {
      method: "POST",
      body: { turnstileToken: turnstileToken(), stamps: [await stamp("JP")] },
      bindings: bindings({ PASSPORT_STAMP_SECRET: undefined }),
    });
    expect(noKey.status).toBe(503);
    expect(logs).toContain(
      JSON.stringify({ event: "passport_backup_failed", category: "stamp_secret_misconfigured" }),
    );
    expect(logs).toContain(JSON.stringify({ event: "passport_backup_failed", category: "Error" }));
  });

  it("logs nothing that identifies a backup, a credential or a nickname", async () => {
    const a = await enable(["JP"], "Secretnick");
    await restore(a.phrase, ["FR"]);
    await restore("0".repeat(RECOVERY_PHRASE_LENGTH));
    await api("/recovery", { method: "POST", cookie: a.cookie });
    await api("", { method: "DELETE", cookie: a.cookie });
    for (const line of logs) {
      expect(Object.keys(JSON.parse(line)).sort()).toEqual(["category", "event"]);
      for (const secret of [a.phrase, a.cookie, "Secretnick", "p1."]) {
        expect(line).not.toContain(secret);
      }
    }
  });
});

// The suite captures console output to audit it; the measurement is printed for docs/operations.md.
const print = console.info.bind(console);

describe("cost per action (PASS-05)", () => {
  interface Meter {
    queries: number;
    rowsRead: number;
    rowsWritten: number;
  }

  /** PASSPORT_DB wrapped to add up D1's own `meta` for every statement (`first` goes through `all`). */
  function meteredDb(meter: Meter): D1Database {
    const raw = new WeakMap<object, D1PreparedStatement>();
    const add = (result: D1Result) => {
      meter.queries += 1;
      meter.rowsRead += result.meta.rows_read ?? 0;
      meter.rowsWritten += result.meta.rows_written ?? 0;
    };
    const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
      const wrapped = {
        bind: (...values: unknown[]) => wrap(statement.bind(...values)),
        run: async () => {
          const result = await statement.run();
          add(result);
          return result;
        },
        all: async () => {
          const result = await statement.all();
          add(result);
          return result;
        },
        first: async (column?: string) => {
          const result = await statement.all<Record<string, unknown>>();
          add(result);
          const row = result.results[0];
          if (row === undefined) return null;
          return column === undefined ? row : (row[column] ?? null);
        },
        raw: statement.raw.bind(statement),
      } as unknown as D1PreparedStatement;
      raw.set(wrapped, statement);
      return wrapped;
    };
    return {
      prepare: (query: string) => wrap(DB.prepare(query)),
      batch: async (statements: D1PreparedStatement[]) => {
        const results = await DB.batch(statements.map((s) => raw.get(s) ?? s));
        for (const result of results) add(result);
        return results;
      },
    } as unknown as D1Database;
  }

  it("reads and writes a few rows per action, measured locally", async () => {
    const meter: Meter = { queries: 0, rowsRead: 0, rowsWritten: 0 };
    const metered = bindings({ PASSPORT_DB: meteredDb(meter) });
    const rows: Record<string, Meter> = {};
    const measure = async <T>(name: string, action: () => Promise<T>): Promise<T> => {
      const before = { ...meter };
      const result = await action();
      rows[name] = {
        queries: meter.queries - before.queries,
        rowsRead: meter.rowsRead - before.rowsRead,
        rowsWritten: meter.rowsWritten - before.rowsWritten,
      };
      return result;
    };
    const go = (path: string, options: CallOptions = {}) =>
      api(path, { ...options, bindings: metered });
    const stamps = (countries: CountryCode[]) => Promise.all(countries.map((c) => stamp(c)));

    const threeStamps = await stamps(["JP", "FR", "BR"]);
    const created = await measure("enable", () =>
      go("", { method: "POST", body: { turnstileToken: turnstileToken(), stamps: threeStamps } }),
    );
    expect(created.status).toBe(201);
    const { phrase } = PassportPhraseResponseSchema.parse(await created.json());
    const cookie = cookieOf(created) as string;

    expect((await measure("read", () => go("", { cookie }))).status).toBe(200);
    const oneMore = await stamps(["KR"]);
    expect(
      (
        await measure("mergeNew", () =>
          go("", { method: "PATCH", cookie, body: { stamps: oneMore } }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await measure("mergeKnown", () =>
          go("", { method: "PATCH", cookie, body: { stamps: oneMore } }),
        )
      ).status,
    ).toBe(200);
    const restored = await measure("restore", () =>
      go("/restore", {
        method: "POST",
        body: { turnstileToken: turnstileToken(), phrase, stamps: [] },
      }),
    );
    expect(restored.status).toBe(200);
    const second = cookieOf(restored) as string;
    const reissued = await measure("reissue", () =>
      go("/recovery", { method: "POST", cookie: second }),
    );
    expect(reissued.status).toBe(200);
    const newPhrase = PassportPhraseResponseSchema.parse(await reissued.json()).phrase;
    const third = cookieOf(await restore(newPhrase)) as string;
    expect(
      (await measure("signOut", () => go("/session", { method: "DELETE", cookie: third }))).status,
    ).toBe(204);
    const fourth = cookieOf(await restore(newPhrase)) as string;
    expect(
      (await measure("delete", () => go("", { method: "DELETE", cookie: fourth }))).status,
    ).toBe(204);

    print(`[PASS-05] D1 per action: ${JSON.stringify(rows)}`);
    // Plan §12 assumes a handful of rows per action; the purge on create and restore is bounded by purgeBatch.
    for (const [name, counts] of Object.entries(rows)) {
      expect(counts.queries, name).toBeLessThanOrEqual(8);
      expect(counts.rowsWritten, name).toBeLessThanOrEqual(10);
      expect(counts.rowsRead, name).toBeLessThanOrEqual(20 + 2 * PASSPORT.backup.purgeBatch);
    }
    expect(rows.mergeKnown?.rowsWritten).toBe(0);
  });
});
