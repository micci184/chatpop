import type { z } from "zod";
import { PASSPORT } from "../../../config/passport";
import {
  HttpErrorBodySchema,
  PassportPhraseResponseSchema,
  PassportStateResponseSchema,
  type PassportStateSchema,
} from "../../../shared/schemas";
import { applyBackupState, readPassport, setBackupStatus } from "./store";

/**
 * Server backup of the Passport (PASS-03, docs/pop-passport-plan.md §5.3–§7), on top of the device store
 * (`./store.ts`). Optional: chat and stamp collection never wait for it.
 *
 * - The sync token is an HttpOnly cookie the browser sends by itself; this module never sees a credential
 *   except the recovery phrase, which it returns to the caller once and never stores.
 * - Changes are queued in the store (`stampsPending`, `nicknamePending`) and uploaded by `syncPassport`:
 *   after a new stamp, on app start and when the Passport screen pulls. No periodic polling. A failed
 *   request leaves the queue as it is, so nothing collected on the device is lost.
 * - When the server no longer knows this device (`passport_signed_out`), the backup is turned off on this
 *   device and `lost` is set. The device never turns a backup on again by itself, so a deleted backup is
 *   not brought back.
 */

const ENDPOINT = "/api/passport";

export type BackupFailure =
  /** The server no longer knows this device. */
  | "signed_out"
  /** Offline, D1 or the API down, Passport stopped: try again later. */
  | "unavailable"
  /** The human check failed: get a new Turnstile token. */
  | "turnstile"
  /** The recovery phrase matched nothing. */
  | "recovery_failed"
  /** No new backups can be created now. */
  | "capacity"
  /** Anything else (an outdated client, a refused body). */
  | "invalid";

export type BackupResult<T = object> = ({ ok: true } & T) | { ok: false; reason: BackupFailure };

type ServerState = z.infer<typeof PassportStateSchema>;

/** Test seam. */
let fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args);

async function request(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ ok: true; json: unknown; status: number } | { ok: false; reason: BackupFailure }> {
  if (!PASSPORT.enabled) return { ok: false, reason: "unavailable" };
  let res: Response;
  try {
    res = await fetchImpl(`${ENDPOINT}${path}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (res.status === 204) return { ok: true, json: null, status: 204 };
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (res.ok) return { ok: true, json, status: res.status };
  const error = HttpErrorBodySchema.safeParse(json);
  const code = error.success ? error.data.error : null;
  switch (code) {
    case "passport_signed_out":
      return { ok: false, reason: "signed_out" };
    case "turnstile_failed":
      return { ok: false, reason: "turnstile" };
    case "recovery_failed":
      return { ok: false, reason: "recovery_failed" };
    case "capacity_reached":
      return { ok: false, reason: "capacity" };
    case "invalid_request":
    case "unsupported_media_type":
    case "forbidden_origin":
    case "not_found":
      return { ok: false, reason: "invalid" };
    default:
      return { ok: false, reason: "unavailable" };
  }
}

function deviceStamps(): string[] {
  return Object.values(readPassport().stamps).filter((s): s is string => typeof s === "string");
}

function signedOut(): void {
  setBackupStatus({ on: false, stampsPending: false, nicknamePending: false, lost: true });
}

function parseState(json: unknown): ServerState | null {
  const parsed = PassportStateResponseSchema.safeParse(json);
  return parsed.success ? parsed.data.passport : null;
}

/**
 * Turn the backup on with this device's stamps and nickname. Returns the recovery phrase to show once;
 * it is not kept anywhere.
 */
export async function enableBackup(
  turnstileToken: string,
): Promise<BackupResult<{ phrase: string }>> {
  const state = readPassport();
  const res = await request("POST", "", {
    turnstileToken,
    stamps: deviceStamps(),
    ...(state.nickname !== null && { nickname: state.nickname }),
  });
  if (!res.ok) return res;
  const body = PassportPhraseResponseSchema.safeParse(res.json);
  if (!body.success) return { ok: false, reason: "invalid" };
  applyBackupState(body.data.passport, afterUpload(state));
  return { ok: true, phrase: body.data.phrase };
}

/** Sign this device in to an existing backup with its phrase, merging this device's stamps. */
export async function restoreBackup(phrase: string, turnstileToken: string): Promise<BackupResult> {
  const state = readPassport();
  const res = await request("POST", "/restore", {
    turnstileToken,
    phrase,
    stamps: deviceStamps(),
  });
  if (!res.ok) return res;
  const server = parseState(res.json);
  if (!server) return { ok: false, reason: "invalid" };
  // On restore the backup's nickname wins over this device's (plan §5.3).
  applyBackupState(server, { ...afterUpload(state), nicknamePending: false });
  return { ok: true };
}

/** What is still to upload once a request built from `sent` succeeded (changes made meanwhile). */
function afterUpload(sent: ReturnType<typeof readPassport>) {
  const now = readPassport();
  const stampsPending = Object.keys(now.stamps).some(
    (country) => sent.stamps[country as keyof typeof sent.stamps] === undefined,
  );
  return { stampsPending, nicknamePending: now.nickname !== sent.nickname };
}

let inFlight: Promise<BackupResult> | null = null;

/**
 * Upload what is queued (stamps, nickname). Does nothing when the backup is off or nothing is queued.
 * Concurrent calls share one request.
 */
export function syncPassport(): Promise<BackupResult> {
  inFlight ??= flush().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function flush(): Promise<BackupResult> {
  const state = readPassport();
  const { on, stampsPending, nicknamePending } = state.backup;
  if (!on || (!stampsPending && !nicknamePending)) return { ok: true };
  const res = await request("PATCH", "", {
    ...(stampsPending && { stamps: deviceStamps() }),
    ...(nicknamePending && { nickname: state.nickname }),
  });
  if (!res.ok) {
    if (res.reason === "signed_out") signedOut();
    return res;
  }
  const server = parseState(res.json);
  if (!server) return { ok: false, reason: "invalid" };
  applyBackupState(server, afterUpload(state));
  return { ok: true };
}

/** Upload what is queued, then read the backup (when the Passport screen opens). */
export async function pullPassport(): Promise<BackupResult> {
  if (!readPassport().backup.on) return { ok: true };
  const synced = await syncPassport();
  if (!synced.ok) return synced;
  const res = await request("GET", "");
  if (!res.ok) {
    if (res.reason === "signed_out") signedOut();
    return res;
  }
  const server = parseState(res.json);
  if (!server) return { ok: false, reason: "invalid" };
  const { stampsPending, nicknamePending } = readPassport().backup;
  applyBackupState(server, { stampsPending, nicknamePending });
  return { ok: true };
}

/** Replace the recovery phrase; every other device is signed out. Returns the new phrase to show once. */
export async function reissuePhrase(): Promise<BackupResult<{ phrase: string }>> {
  const res = await request("POST", "/recovery");
  if (!res.ok) {
    if (res.reason === "signed_out") signedOut();
    return res;
  }
  const body = PassportPhraseResponseSchema.safeParse(res.json);
  if (!body.success) return { ok: false, reason: "invalid" };
  const { stampsPending, nicknamePending } = readPassport().backup;
  applyBackupState(body.data.passport, { stampsPending, nicknamePending });
  return { ok: true, phrase: body.data.phrase };
}

/** Sign this device out of the backup. The backup and this device's collection both stay. */
export async function signOutDevice(): Promise<BackupResult> {
  const res = await request("DELETE", "/session");
  if (!res.ok) return res;
  setBackupStatus({ on: false, stampsPending: false, nicknamePending: false, lost: false });
  return { ok: true };
}

/** Delete the server backup and every device's access to it. This device keeps its collection. */
export async function deleteBackup(): Promise<BackupResult> {
  const res = await request("DELETE", "");
  if (!res.ok && res.reason !== "signed_out") return res;
  setBackupStatus({ on: false, stampsPending: false, nicknamePending: false, lost: false });
  return { ok: true };
}

/** The UI has explained that the backup is gone. */
export function acknowledgeBackupLost(): void {
  setBackupStatus({ lost: false });
}

/** @internal Test seam only. */
export function setBackupFetchForTests(impl: typeof fetch | null): void {
  fetchImpl = impl ?? ((...args) => globalThis.fetch(...args));
  inFlight = null;
}
