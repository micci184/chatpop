import { type Context, Hono } from "hono";
import type { z } from "zod";
import type { CountryCode } from "../../shared/geo";
import { normalizeRecoveryPhrase } from "../../shared/passport";
import {
  type HttpErrorBodySchema,
  PassportCreateRequestSchema,
  PassportRestoreRequestSchema,
  PassportUpdateRequestSchema,
} from "../../shared/schemas";
import { PASSPORT_TURNSTILE_ACTION } from "../../shared/turnstile";
import type { AppBindings } from "../env";
import { errorCategory } from "../error-category";
import { isJsonContentType, readBoundedText } from "../http/body";
import { type BackupState, BackupStore, type DeviceAuth } from "../passport/backup-store";
import {
  clearPassportCookie,
  readPassportCookie,
  serializePassportCookie,
} from "../passport/cookie";
import { signStamp, verifyStamp } from "../passport/stamp";
import { isPassportRunning } from "../passport/switch";
import { isEmergencyStopOn } from "../security/emergency-stop";
import { resolveVerifyHuman } from "../security/human-verification";

/**
 * POP Passport backup API (PASS-03, docs/protocol.md "Passport backup API", plan §7). Optional: the chat
 * path never calls it, so D1 being down or this API being stopped changes nothing for chatting or for
 * collecting stamps on the device.
 *
 * - Every route: no-store; `503 service_unavailable` before anything else (no D1 access) during the
 *   emergency stop or while Passport is stopped (`PASSPORT_STOP`, `PASSPORT.enabled`) or unbound.
 * - CSRF: the exact same-origin `Origin` check on every state-changing method; JSON bodies only; the
 *   `SameSite=Strict` cookie. `GET` is also refused when the browser says it is cross-site.
 * - The Passport is found only from a credential: the sync cookie, or the recovery phrase on restore.
 *   No route takes a Passport id and no response carries one.
 * - Stamps sent by a device are merged only if their signature checks out; others are left out.
 * - Logs: `{event, category}` with fixed categories only, never a credential, stamp, nickname or id.
 */
export const passportRoutes = new Hono<{ Bindings: AppBindings }>();

type Env = { Bindings: AppBindings };
type ErrorCode = z.infer<typeof HttpErrorBodySchema>["error"];

/** Upper bound on a body: a full set of stamps (one per country, ≤ 66 chars each) fits with room. */
const MAX_BODY_BYTES = 32 * 1024;

function fail(c: Context<Env>, error: ErrorCode, status: 400 | 401 | 403 | 415 | 503) {
  return c.json({ error }, status);
}

/** Same origin: an `Origin` equal to the request's own; for `GET` without one, not a cross-site fetch. */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (origin !== null) return origin === new URL(request.url).origin;
  if (request.method !== "GET") return false;
  const site = request.headers.get("Sec-Fetch-Site");
  return site === null || site === "same-origin" || site === "none";
}

function stampSecrets(env: AppBindings): (string | undefined)[] {
  return [env.PASSPORT_STAMP_SECRET, env.PASSPORT_STAMP_SECRET_PREVIOUS];
}

/** Countries of the stamps whose signature checks out; anything else is left out. */
async function verifiedCountries(
  env: AppBindings,
  stamps: readonly string[],
): Promise<CountryCode[]> {
  const secrets = stampSecrets(env);
  const countries = new Set<CountryCode>();
  for (const stamp of stamps) {
    const verified = await verifyStamp(secrets, stamp);
    if (verified) countries.add(verified.country);
  }
  return [...countries];
}

/** The state as sent to the device: one freshly signed stamp per stored country. */
async function present(env: AppBindings, state: BackupState, now: number) {
  const stamps = await Promise.all(
    state.countries.map((country) => signStamp(env.PASSPORT_STAMP_SECRET, country, now)),
  );
  return { nickname: state.nickname, stamps };
}

async function readJson(c: Context<Env>): Promise<unknown> {
  if (!isJsonContentType(c.req.header("Content-Type"))) return UNSUPPORTED;
  const text = await readBoundedText(c.req.raw, MAX_BODY_BYTES);
  if (text === null) return INVALID;
  try {
    return JSON.parse(text);
  } catch {
    return INVALID;
  }
}

const UNSUPPORTED = Symbol("unsupported");
const INVALID = Symbol("invalid");

function store(env: AppBindings): BackupStore {
  return new BackupStore(env.PASSPORT_DB);
}

async function authenticate(c: Context<Env>, now: number): Promise<DeviceAuth | null> {
  const auth = await store(c.env).authenticate(
    readPassportCookie(c.req.header("Cookie") ?? null),
    now,
  );
  if (auth?.renewed) {
    const token = readPassportCookie(c.req.header("Cookie") ?? null);
    if (token) c.header("Set-Cookie", serializePassportCookie(token));
  }
  return auth;
}

function signedOut(c: Context<Env>) {
  c.header("Set-Cookie", clearPassportCookie());
  return fail(c, "passport_signed_out", 401);
}

async function verifyHuman(c: Context<Env>, token: string) {
  const verify = resolveVerifyHuman(c.req.url, c.env.TURNSTILE_SECRET_KEY, {
    action: PASSPORT_TURNSTILE_ACTION,
  });
  const verdict = await verify(token);
  if (verdict.success) return null;
  if (verdict.reason === "unavailable" || verdict.reason === "invalid_response") {
    return fail(c, "service_unavailable", 503);
  }
  return fail(c, "turnstile_failed", 403);
}

passportRoutes.use(async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (isEmergencyStopOn(c.env) || !isPassportRunning(c.env) || !c.env.PASSPORT_DB) {
    return fail(c, "service_unavailable", 503);
  }
  if (!isSameOrigin(c.req.raw)) return c.json({ error: "forbidden_origin" }, 403);
  await next();
  c.header("Cache-Control", "no-store");
});

// D1 unreachable, a missing stamp secret, …: `503`, and the device keeps its changes and retries later.
passportRoutes.onError((err, c) => {
  console.warn(JSON.stringify({ event: "passport_backup_failed", category: errorCategory(err) }));
  c.header("Cache-Control", "no-store");
  return c.json({ error: "service_unavailable" }, 503);
});

passportRoutes.post("/", async (c) => {
  const json = await readJson(c);
  if (json === UNSUPPORTED) return fail(c, "unsupported_media_type", 415);
  const body = PassportCreateRequestSchema.safeParse(json);
  if (!body.success) return fail(c, "invalid_request", 400);
  const refused = await verifyHuman(c, body.data.turnstileToken);
  if (refused) return refused;
  const now = Date.now();
  const countries = await verifiedCountries(c.env, body.data.stamps);
  const created = await store(c.env).create(countries, body.data.nickname ?? null, now);
  if (!created) {
    console.warn(JSON.stringify({ event: "passport_capacity_reached", category: "global_cap" }));
    return fail(c, "capacity_reached", 503);
  }
  c.header("Set-Cookie", serializePassportCookie(created.token));
  return c.json(
    { phrase: created.phrase, passport: await present(c.env, created.state, now) },
    201,
  );
});

passportRoutes.get("/", async (c) => {
  const now = Date.now();
  const auth = await authenticate(c, now);
  if (!auth) return signedOut(c);
  const state = await store(c.env).read(auth.passportId);
  if (!state) return signedOut(c);
  return c.json({ passport: await present(c.env, state, now) }, 200);
});

passportRoutes.patch("/", async (c) => {
  const json = await readJson(c);
  if (json === UNSUPPORTED) return fail(c, "unsupported_media_type", 415);
  const body = PassportUpdateRequestSchema.safeParse(json);
  if (!body.success) return fail(c, "invalid_request", 400);
  const now = Date.now();
  const auth = await authenticate(c, now);
  if (!auth) return signedOut(c);
  const countries =
    body.data.stamps === undefined ? undefined : await verifiedCountries(c.env, body.data.stamps);
  const state = await store(c.env).update(
    auth.passportId,
    {
      ...(countries !== undefined && { countries }),
      ...(body.data.nickname !== undefined && { nickname: body.data.nickname }),
    },
    now,
  );
  if (!state) return signedOut(c);
  return c.json({ passport: await present(c.env, state, now) }, 200);
});

passportRoutes.post("/restore", async (c) => {
  const json = await readJson(c);
  if (json === UNSUPPORTED) return fail(c, "unsupported_media_type", 415);
  const body = PassportRestoreRequestSchema.safeParse(json);
  if (!body.success) return fail(c, "invalid_request", 400);
  const refused = await verifyHuman(c, body.data.turnstileToken);
  if (refused) return refused;
  const now = Date.now();
  const phrase = normalizeRecoveryPhrase(body.data.phrase);
  // One answer for a malformed, unknown, reissued or deleted phrase.
  if (phrase === null) return fail(c, "recovery_failed", 403);
  const countries = await verifiedCountries(c.env, body.data.stamps);
  const restored = await store(c.env).restore(phrase, countries, now);
  if (!restored) return fail(c, "recovery_failed", 403);
  c.header("Set-Cookie", serializePassportCookie(restored.token));
  return c.json({ passport: await present(c.env, restored.state, now) }, 200);
});

passportRoutes.post("/recovery", async (c) => {
  const now = Date.now();
  const auth = await authenticate(c, now);
  if (!auth) return signedOut(c);
  const reissued = await store(c.env).reissue(auth, now);
  if (!reissued) return signedOut(c);
  return c.json(
    { phrase: reissued.phrase, passport: await present(c.env, reissued.state, now) },
    200,
  );
});

passportRoutes.delete("/session", async (c) => {
  const auth = await store(c.env).authenticate(
    readPassportCookie(c.req.header("Cookie") ?? null),
    Date.now(),
  );
  if (auth) await store(c.env).signOut(auth);
  c.header("Set-Cookie", clearPassportCookie());
  return c.body(null, 204);
});

passportRoutes.delete("/", async (c) => {
  const auth = await authenticate(c, Date.now());
  if (!auth) return signedOut(c);
  await store(c.env).delete(auth);
  c.header("Set-Cookie", clearPassportCookie());
  return c.body(null, 204);
});
