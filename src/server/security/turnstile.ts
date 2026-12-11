import { z } from "zod";
import { isTurnstileTestKey } from "../../shared/turnstile";

/**
 * Cloudflare Turnstile server-side validation (Siteverify), I-19.
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 *
 * Fail closed: anything other than a well-formed `success: true` answer whose `hostname` and `action`
 * match what this request expects is a rejection. Tokens, the secret and IPs are never logged; operator
 * logs carry only fixed category strings.
 *
 * Privacy decision: `remoteip` is NOT sent. Siteverify does not require it, and sending it would hand
 * every visitor's IP to a third party on top of what the widget already sees.
 */

export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Per attempt. Siteverify answers in well under a second; past this the user is better served by a retry. */
export const SITEVERIFY_TIMEOUT_MS = 3_000;

/**
 * Attempts per token. A network error, timeout, 5xx or `internal-error` is retried once with the same
 * `idempotency_key`, as Cloudflare recommends, so the retry cannot count as a second redemption of the token.
 * Worst case for the user: 2 × {@link SITEVERIFY_TIMEOUT_MS}.
 */
export const SITEVERIFY_ATTEMPTS = 2;

/** Turnstile tokens are valid for 300 s; a token is never worth remembering for longer. */
export const TOKEN_TTL_MS = 300_000;

/**
 * Why a token was not accepted. Internal only: the route answers `503 service_unavailable` for `unavailable` and
 * `invalid_response` (Siteverify itself failed: an outage for everyone, not the user's fault) and
 * `403 turnstile_failed` for everything else.
 */
export type TurnstileFailure =
  | "replayed" // seen by this isolate before, or Siteverify said `timeout-or-duplicate`
  | "rejected" // `success: false` for any other reason
  | "hostname_mismatch"
  | "action_mismatch"
  | "unavailable" // network error, timeout, 5xx or `internal-error`, after the retry
  | "invalid_response"; // another non-2xx, or not the JSON shape Siteverify documents

export type TurnstileResult = { success: true } | { success: false; reason: TurnstileFailure };

/**
 * `TURNSTILE_SECRET_KEY` is missing, or is a public test key outside local development. Answered with
 * `500 internal_error` and logged as `turnstile_secret_misconfigured` (src/server/error-category.ts).
 */
export class TurnstileSecretError extends Error {
  constructor() {
    super("TURNSTILE_SECRET_KEY is missing or not allowed in this environment");
    this.name = "TurnstileSecretError";
  }
}

const SiteverifyResponseSchema = z.object({
  success: z.boolean(),
  hostname: z.string().optional(),
  action: z.string().optional(),
  "error-codes": z.array(z.string()).optional(),
});

/** Error codes that point at our own configuration; worth an operator log line (fixed strings only). */
const OPERATOR_ERROR_CODES = new Set([
  "missing-input-secret",
  "invalid-input-secret",
  "bad-request",
  "internal-error",
]);

/**
 * Per-isolate guard against replaying one token. Siteverify's own single-use check is eventually
 * consistent (two near-simultaneous validations can both pass), so each token is claimed here first.
 * Only a SHA-256 digest is kept, in memory, for the token's lifetime; nothing is persisted.
 *
 * Best effort and per isolate: other isolates and locations have their own map, and a token is claimed before
 * Siteverify sees it (that is what closes the concurrent-replay window), so a flood of junk tokens can fill the
 * map and evict genuine entries. Siteverify's own `timeout-or-duplicate` remains the real protection.
 */
export class TokenReplayGuard {
  readonly #seen = new Map<string, number>();

  constructor(
    readonly maxEntries = 10_000,
    readonly ttlMs = TOKEN_TTL_MS,
  ) {}

  /** `true` the first time `token` is presented within `ttlMs`, `false` on any repeat. */
  async claim(token: string, now: number = Date.now()): Promise<boolean> {
    const digest = await sha256Hex(token);
    const expiresAt = this.#seen.get(digest);
    if (expiresAt !== undefined && expiresAt > now) return false;
    this.#prune(now);
    this.#seen.set(digest, now + this.ttlMs);
    return true;
  }

  get size(): number {
    return this.#seen.size;
  }

  #prune(now: number): void {
    // Map iteration is in insertion order, which is also expiry order (constant TTL).
    for (const [digest, expiresAt] of this.#seen) {
      if (expiresAt > now && this.#seen.size < this.maxEntries) break;
      this.#seen.delete(digest);
    }
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const defaultReplayGuard = new TokenReplayGuard();

export interface VerifyTurnstileOptions {
  /** `TURNSTILE_SECRET_KEY`. */
  secret: string | undefined;
  /** The hostname the token must have been issued on: this request's own host. */
  expectedHostname: string;
  /** The widget action the token must carry. */
  expectedAction: string;
  /**
   * Local development only: accept Cloudflare's test secret keys. Their answers always report
   * `hostname: "example.com"` and no `action`, so hostname and action are not checked for them.
   */
  allowTestSecret: boolean;
  fetch?: typeof fetch;
  replayGuard?: TokenReplayGuard;
  timeoutMs?: number;
}

/** Throws {@link TurnstileSecretError} unless `secret` may be used here. Runs before any network call. */
export function assertTurnstileSecret(
  secret: string | undefined,
  allowTestSecret: boolean,
): asserts secret is string {
  if (typeof secret !== "string" || secret.trim() === "") throw new TurnstileSecretError();
  if (isTurnstileTestKey(secret) && !allowTestSecret) throw new TurnstileSecretError();
}

function logOperatorEvent(category: string): void {
  console.warn(JSON.stringify({ event: "turnstile_siteverify", category }));
}

type SiteverifyAnswer = z.infer<typeof SiteverifyResponseSchema>;
type Attempt =
  | { kind: "answer"; answer: SiteverifyAnswer }
  | { kind: "unavailable" }
  | { kind: "invalid_response" };

/** One Siteverify request. `unavailable` is worth retrying; `invalid_response` and answers are final. */
async function callSiteverify(
  body: URLSearchParams,
  options: VerifyTurnstileOptions,
): Promise<Attempt> {
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? SITEVERIFY_TIMEOUT_MS),
    });
  } catch {
    return { kind: "unavailable" };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return response.status >= 500 ? { kind: "unavailable" } : { kind: "invalid_response" };
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { kind: "invalid_response" };
  }
  const parsed = SiteverifyResponseSchema.safeParse(json);
  if (!parsed.success) return { kind: "invalid_response" };
  if (!parsed.data.success && parsed.data["error-codes"]?.includes("internal-error")) {
    return { kind: "unavailable" };
  }
  return { kind: "answer", answer: parsed.data };
}

/** Validates `token` with Siteverify. Throws only {@link TurnstileSecretError}; every other failure is a result. */
export async function verifyTurnstile(
  token: string,
  options: VerifyTurnstileOptions,
): Promise<TurnstileResult> {
  const { secret, allowTestSecret } = options;
  assertTurnstileSecret(secret, allowTestSecret);
  const isTestSecret = isTurnstileTestKey(secret);

  // Test sitekeys always produce the same dummy token, so the local guard would block every local session after
  // the first. Test secrets only run in local development; use the "spent" test secret to exercise replays.
  if (!isTestSecret && !(await (options.replayGuard ?? defaultReplayGuard).claim(token))) {
    return { success: false, reason: "replayed" };
  }

  const body = new URLSearchParams({
    secret,
    response: token,
    idempotency_key: crypto.randomUUID(),
  });
  let outcome: Attempt = { kind: "unavailable" };
  for (let attempt = 0; attempt < SITEVERIFY_ATTEMPTS; attempt += 1) {
    outcome = await callSiteverify(body, options);
    if (outcome.kind !== "unavailable") break;
  }
  if (outcome.kind !== "answer") {
    logOperatorEvent(outcome.kind);
    return { success: false, reason: outcome.kind };
  }
  const result = outcome.answer;
  const errorCodes = result["error-codes"] ?? [];

  if (!result.success) {
    for (const code of errorCodes) if (OPERATOR_ERROR_CODES.has(code)) logOperatorEvent(code);
    return {
      success: false,
      reason: errorCodes.includes("timeout-or-duplicate") ? "replayed" : "rejected",
    };
  }
  if (isTestSecret) return { success: true };
  if (result.hostname !== options.expectedHostname) {
    return { success: false, reason: "hostname_mismatch" };
  }
  if (result.action !== options.expectedAction) {
    return { success: false, reason: "action_mismatch" };
  }
  return { success: true };
}
