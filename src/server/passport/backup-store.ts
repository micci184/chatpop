import { PASSPORT } from "../../config/passport";
import { type CountryCode, isCountryCode } from "../../shared/geo";
import {
  credentialHash,
  newPassportId,
  newRecoveryPhrase,
  newSyncToken,
  SYNC_TOKEN_PATTERN,
} from "./credentials";

/**
 * The Passport backup in Cloudflare D1 (PASS-03, docs/pop-passport-plan.md §5.2–§7). Schema:
 * `migrations/passport/0001_passport.sql`.
 *
 * Every operation is one D1 `batch()` (a single transaction) or one statement, so concurrent devices never
 * see half an operation. Stamps are stored as a sorted JSON set of country codes; a merge is one `UPDATE`
 * that writes only when the incoming set adds a country, so a repeated or duplicate upload writes nothing.
 * A Passport is only ever found from a credential hash: no function here takes an id from a client.
 */

export interface BackupState {
  readonly nickname: string | null;
  readonly countries: readonly CountryCode[];
}

export interface BackupLimits {
  readonly syncTokenTtlMs: number;
  readonly retentionMs: number;
  readonly maxDevices: number;
  readonly maxPassports: number;
  readonly purgeBatch: number;
}

/** A signed-in device: its Passport and, when the token was renewed, the cookie lifetime to send again. */
export interface DeviceAuth {
  readonly passportId: string;
  readonly tokenHash: string;
  readonly renewed: boolean;
}

interface StateRow {
  display_name: string | null;
  country_codes: string;
}

/** The Passport whose recovery hash is `?1` (restore: every statement finds it again, inside the batch). */
const BY_RECOVERY = "(SELECT id FROM passports WHERE recovery_hash = ?1)";

function selectState(id = "?1"): string {
  return `SELECT display_name, country_codes FROM passports WHERE id = ${id}`;
}

/** Union of the stored set and `?2` (a JSON array), sorted; written only if `?2` adds a country. */
function mergeCountries(id = "?1"): string {
  return `UPDATE passports
  SET country_codes = (
        SELECT json_group_array(value) FROM (
          SELECT value FROM json_each(passports.country_codes)
          UNION
          SELECT value FROM json_each(?2)
          ORDER BY value
        )
      ),
      updated_at = ?3
  WHERE id = ${id}
    AND EXISTS (
      SELECT value FROM json_each(?2)
      EXCEPT
      SELECT value FROM json_each(passports.country_codes)
    )`;
}

const SET_NICKNAME =
  "UPDATE passports SET display_name = ?2, updated_at = ?3 WHERE id = ?1 AND display_name IS NOT ?2";

function toState(row: StateRow | null | undefined): BackupState | null {
  if (!row) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.country_codes);
  } catch {
    parsed = [];
  }
  const countries = Array.isArray(parsed) ? parsed.filter(isCountryCode).sort() : [];
  return { nickname: row.display_name, countries: [...new Set(countries)] };
}

function countriesJson(countries: readonly CountryCode[]): string {
  return JSON.stringify([...new Set(countries)].sort());
}

export class BackupStore {
  constructor(
    private readonly db: D1Database,
    private readonly limits: BackupLimits = PASSPORT.backup,
  ) {}

  /**
   * Turn the backup on: a new Passport with `countries` and `nickname`, and this device signed in.
   * `null` when the global cap is reached (checked in the same statement as the insert).
   */
  async create(
    countries: readonly CountryCode[],
    nickname: string | null,
    now: number,
  ): Promise<{ phrase: string; token: string; state: BackupState } | null> {
    await this.purge(now);
    const id = newPassportId();
    const phrase = newRecoveryPhrase();
    const token = newSyncToken();
    const [recoveryHash, tokenHash] = await Promise.all([
      credentialHash(phrase),
      credentialHash(token),
    ]);
    // Judged by the device row: D1 also counts the counter trigger's write in the Passport insert.
    const [, inserted] = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO passports
             (id, display_name, country_codes, recovery_hash, created_at, updated_at, last_active_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?5, ?5
           WHERE (SELECT n FROM passport_count WHERE id = 1) < ?6`,
        )
        .bind(id, nickname, countriesJson(countries), recoveryHash, now, this.limits.maxPassports),
      this.db
        .prepare(
          `INSERT INTO passport_sessions (token_hash, passport_id, created_at, expires_at)
           SELECT ?1, id, ?3, ?4 FROM passports WHERE id = ?2`,
        )
        .bind(tokenHash, id, now, now + this.limits.syncTokenTtlMs),
    ]);
    if (inserted?.meta.changes !== 1) return null;
    return {
      phrase,
      token,
      state: { nickname, countries: [...new Set(countries)].sort() },
    };
  }

  /**
   * The device a sync token from a cookie belongs to, or `null` (malformed, unknown, expired, revoked).
   * A token with less than half its lifetime left is renewed, which also marks the Passport as in use.
   */
  async authenticate(token: string | null, now: number): Promise<DeviceAuth | null> {
    if (token === null || !SYNC_TOKEN_PATTERN.test(token)) return null;
    const tokenHash = await credentialHash(token);
    const row = await this.db
      .prepare(
        "SELECT passport_id, expires_at FROM passport_sessions WHERE token_hash = ?1 AND expires_at > ?2",
      )
      .bind(tokenHash, now)
      .first<{ passport_id: string; expires_at: number }>();
    if (!row) return null;
    const renewed = row.expires_at - now < this.limits.syncTokenTtlMs / 2;
    if (renewed) {
      await this.db.batch([
        this.db
          .prepare("UPDATE passport_sessions SET expires_at = ?2 WHERE token_hash = ?1")
          .bind(tokenHash, now + this.limits.syncTokenTtlMs),
        this.db
          .prepare("UPDATE passports SET last_active_at = ?2 WHERE id = ?1")
          .bind(row.passport_id, now),
      ]);
    }
    return { passportId: row.passport_id, tokenHash, renewed };
  }

  /** The stored state, or `null` if the Passport is gone. */
  async read(passportId: string): Promise<BackupState | null> {
    return toState(await this.db.prepare(selectState()).bind(passportId).first<StateRow>());
  }

  /**
   * Merge `countries` into the set and / or set the nickname (`null` clears it, `undefined` leaves it), in
   * one transaction. Nothing is written when nothing changes. `null` if the Passport is gone.
   */
  async update(
    passportId: string,
    change: { countries?: readonly CountryCode[]; nickname?: string | null },
    now: number,
  ): Promise<BackupState | null> {
    const statements: D1PreparedStatement[] = [];
    if (change.countries !== undefined && change.countries.length > 0) {
      statements.push(
        this.db.prepare(mergeCountries()).bind(passportId, countriesJson(change.countries), now),
      );
    }
    if (change.nickname !== undefined) {
      statements.push(this.db.prepare(SET_NICKNAME).bind(passportId, change.nickname, now));
    }
    statements.push(this.db.prepare(selectState()).bind(passportId));
    const results = await this.db.batch<StateRow>(statements);
    return toState(results.at(-1)?.results[0]);
  }

  /**
   * Sign a new device in with the recovery phrase (already normalised) and merge its countries; the
   * server's nickname is kept. `null` for a phrase that matches nothing. The oldest devices beyond
   * `maxDevices` are signed out.
   */
  async restore(
    phrase: string,
    countries: readonly CountryCode[],
    now: number,
  ): Promise<{ token: string; state: BackupState } | null> {
    await this.purge(now);
    const token = newSyncToken();
    const [recoveryHash, tokenHash] = await Promise.all([
      credentialHash(phrase),
      credentialHash(token),
    ]);
    // One transaction, every statement keyed by the recovery hash: a phrase reissued or a backup deleted
    // meanwhile matches nothing, and nothing is written.
    const statements: D1PreparedStatement[] = [
      this.db
        .prepare(
          `INSERT INTO passport_sessions (token_hash, passport_id, created_at, expires_at)
           SELECT ?2, id, ?3, ?4 FROM passports WHERE recovery_hash = ?1`,
        )
        .bind(recoveryHash, tokenHash, now, now + this.limits.syncTokenTtlMs),
      this.db
        .prepare(
          `DELETE FROM passport_sessions
           WHERE passport_id = ${BY_RECOVERY} AND token_hash <> ?2 AND token_hash NOT IN (
             SELECT token_hash FROM passport_sessions
             WHERE passport_id = ${BY_RECOVERY} AND token_hash <> ?2
             ORDER BY created_at DESC, token_hash DESC
             LIMIT ?3
           )`,
        )
        .bind(recoveryHash, tokenHash, this.limits.maxDevices - 1),
      this.db
        .prepare("UPDATE passports SET last_active_at = ?2 WHERE recovery_hash = ?1")
        .bind(recoveryHash, now),
    ];
    if (countries.length > 0) {
      statements.push(
        this.db
          .prepare(mergeCountries(BY_RECOVERY))
          .bind(recoveryHash, countriesJson(countries), now),
      );
    }
    statements.push(this.db.prepare(selectState(BY_RECOVERY)).bind(recoveryHash));
    const results = await this.db.batch<StateRow>(statements);
    if (results[0]?.meta.changes !== 1) return null;
    const state = toState(results.at(-1)?.results[0]);
    return state ? { token, state } : null;
  }

  /** Replace the phrase and sign out every other device. `null` if the Passport is gone. */
  async reissue(
    auth: DeviceAuth,
    now: number,
  ): Promise<{ phrase: string; state: BackupState } | null> {
    const phrase = newRecoveryPhrase();
    const recoveryHash = await credentialHash(phrase);
    const results = await this.db.batch<StateRow>([
      this.db
        .prepare("UPDATE passports SET recovery_hash = ?2, last_active_at = ?3 WHERE id = ?1")
        .bind(auth.passportId, recoveryHash, now),
      this.db
        .prepare("DELETE FROM passport_sessions WHERE passport_id = ?1 AND token_hash <> ?2")
        .bind(auth.passportId, auth.tokenHash),
      this.db.prepare(selectState()).bind(auth.passportId),
    ]);
    if (results[0]?.meta.changes !== 1) return null;
    const state = toState(results.at(-1)?.results[0]);
    return state ? { phrase, state } : null;
  }

  /** Sign this device out. The backup stays. */
  async signOut(auth: DeviceAuth): Promise<void> {
    await this.db
      .prepare("DELETE FROM passport_sessions WHERE token_hash = ?1")
      .bind(auth.tokenHash)
      .run();
  }

  /** Delete the backup and every credential, in one transaction (not left to the cascade alone). */
  async delete(auth: DeviceAuth): Promise<void> {
    await this.db.batch([
      this.db.prepare("DELETE FROM passport_sessions WHERE passport_id = ?1").bind(auth.passportId),
      this.db.prepare("DELETE FROM passports WHERE id = ?1").bind(auth.passportId),
    ]);
  }

  /**
   * One bounded purge step (no Cron Trigger): at most `purgeBatch` expired tokens and `purgeBatch` backups
   * unused for `retentionMs`, with their tokens. Runs before create and restore.
   */
  async purge(now: number): Promise<void> {
    const unusedSince = now - this.limits.retentionMs;
    const stale = `SELECT id FROM passports WHERE last_active_at <= ?1
                   ORDER BY last_active_at, id LIMIT ?2`;
    await this.db.batch([
      this.db
        .prepare(
          `DELETE FROM passport_sessions WHERE token_hash IN (
             SELECT token_hash FROM passport_sessions WHERE expires_at <= ?1 LIMIT ?2)`,
        )
        .bind(now, this.limits.purgeBatch),
      this.db
        .prepare(`DELETE FROM passport_sessions WHERE passport_id IN (${stale})`)
        .bind(unusedSince, this.limits.purgeBatch),
      this.db
        .prepare(`DELETE FROM passports WHERE id IN (${stale})`)
        .bind(unusedSince, this.limits.purgeBatch),
    ]);
  }
}
