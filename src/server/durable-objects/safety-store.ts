import type { ReportReason } from "../../shared/types";
import { type ReportRate, reportRetryAfterMs } from "../security/report-limit";

/**
 * Block and report records of the Coordinator DO (I-21), in its SQLite storage. This is the only data
 * the DO persists besides the alarm; docs/architecture.md "Blocks and reports" lists every column.
 *
 * - **blocks**: `(blocker_session_id, blocked_session_id, created_at, expires_at)`. `expires_at` is the
 *   blocker's `sessionExpiresAt`: after it that `sessionId` can never connect again, so the row has no
 *   use. At most `blockMaxPerSession` rows per blocker; a further block replaces the blocker's oldest.
 * - **reports**: `(id, created_at, expires_at, reason, match_id, reporter_session_id,
 *   reported_session_id)`. `id` is a fresh random UUID (the operator's handle for a report), `expires_at`
 *   is `created_at + reportTtlMs`. One report per reporter and match. At most `reportMaxStored` rows.
 *
 * Never a message body, `clientMsgId`, token, cookie, Turnstile token, IP, user agent or free text: the
 * only user input stored is the `reason` enum, and the ids are the server's own internal ids. Every row
 * is deleted by the DO's single expiry alarm once `expires_at` has passed (`purgeExpired`, fed into the
 * alarm by `nextExpiry`).
 *
 * Every method is synchronous (DO SQLite runs in-process), so blocks can be consulted inside a matching
 * transition without an `await` (class invariant of `MatchingCoordinator`). The tables are created on the
 * first block or report, so an object that never had one stores nothing at all.
 */

export interface SafetyLimits {
  readonly reportRate: ReportRate;
  readonly reportTtlMs: number;
  readonly reportMaxStored: number;
  readonly reportStoreFullRetryAfterMs: number;
  readonly blockMaxPerSession: number;
}

export interface ReportInput {
  readonly reporterSessionId: string;
  readonly reportedSessionId: string;
  readonly matchId: string;
  readonly reason: ReportReason;
  readonly now: number;
}

/** What happened to a report: stored, already stored for this match, or refused by a limit. */
export type ReportOutcome =
  | { readonly kind: "recorded" }
  | { readonly kind: "duplicate" }
  | { readonly kind: "rate_limited"; readonly retryAfterMs: number }
  | { readonly kind: "store_full"; readonly retryAfterMs: number };

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS blocks (
    blocker_session_id TEXT NOT NULL,
    blocked_session_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (blocker_session_id, blocked_session_id)
  )`,
  "CREATE INDEX IF NOT EXISTS blocks_by_blocked ON blocks (blocked_session_id)",
  "CREATE INDEX IF NOT EXISTS blocks_by_expiry ON blocks (expires_at)",
  `CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    reason TEXT NOT NULL,
    match_id TEXT NOT NULL,
    reporter_session_id TEXT NOT NULL,
    reported_session_id TEXT NOT NULL,
    UNIQUE (reporter_session_id, match_id)
  )`,
  "CREATE INDEX IF NOT EXISTS reports_by_expiry ON reports (expires_at)",
] as const;

export const SAFETY_TABLES = ["blocks", "reports"] as const;

export class SafetyStore {
  private schemaReady = false;
  /** Bumped on every write that adds a row, so the DO knows to re-arm its alarm. */
  revision = 0;

  constructor(private readonly sql: SqlStorage) {}

  /**
   * Record that `blocker` blocked `blocked` until `expiresAt` (the blocker's session expiry). Idempotent
   * for the same pair. If the blocker already has `max` blocks, its oldest ones make room.
   */
  addBlock(blocker: string, blocked: string, expiresAt: number, now: number, max: number): void {
    this.ensureSchema();
    const existing = this.sql
      .exec(
        "SELECT 1 FROM blocks WHERE blocker_session_id = ? AND blocked_session_id = ?",
        blocker,
        blocked,
      )
      .toArray();
    if (existing.length > 0) return;
    const { n } = this.sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM blocks WHERE blocker_session_id = ?", blocker)
      .one();
    if (n >= max) {
      this.sql.exec(
        `DELETE FROM blocks WHERE rowid IN (
          SELECT rowid FROM blocks WHERE blocker_session_id = ? ORDER BY created_at, rowid LIMIT ?
        )`,
        blocker,
        n - max + 1,
      );
    }
    this.sql.exec(
      "INSERT INTO blocks (blocker_session_id, blocked_session_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
      blocker,
      blocked,
      now,
      expiresAt,
    );
    this.revision++;
  }

  /**
   * Every session `sessionId` must not be paired with at `now`: those it blocked and those that blocked
   * it (a block keeps both sides apart).
   */
  excludedPeers(sessionId: string, now: number): ReadonlySet<string> {
    if (!this.hasSchema()) return new Set();
    const rows = this.sql
      .exec<{ peer: string }>(
        `SELECT blocked_session_id AS peer FROM blocks WHERE blocker_session_id = ? AND expires_at > ?
         UNION
         SELECT blocker_session_id AS peer FROM blocks WHERE blocked_session_id = ? AND expires_at > ?`,
        sessionId,
        now,
        sessionId,
        now,
      )
      .toArray();
    return new Set(rows.map((row) => row.peer));
  }

  /**
   * File a report, in this order: a second report by the same reporter for the same match changes
   * nothing (`duplicate`); then the reporter's rate (`rate_limited`); then the global cap (`store_full`).
   */
  fileReport(input: ReportInput, limits: SafetyLimits): ReportOutcome {
    this.ensureSchema();
    const duplicate = this.sql
      .exec(
        "SELECT 1 FROM reports WHERE reporter_session_id = ? AND match_id = ?",
        input.reporterSessionId,
        input.matchId,
      )
      .toArray();
    if (duplicate.length > 0) return { kind: "duplicate" };

    const filedAt = this.sql
      .exec<{ created_at: number }>(
        "SELECT created_at FROM reports WHERE reporter_session_id = ? AND created_at > ?",
        input.reporterSessionId,
        input.now - limits.reportRate.windowMs,
      )
      .toArray()
      .map((row) => row.created_at);
    const retryAfterMs = reportRetryAfterMs(filedAt, input.now, limits.reportRate);
    if (retryAfterMs > 0) return { kind: "rate_limited", retryAfterMs };

    const { n } = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM reports").one();
    if (n >= limits.reportMaxStored) {
      return { kind: "store_full", retryAfterMs: limits.reportStoreFullRetryAfterMs };
    }

    this.sql.exec(
      `INSERT INTO reports
        (id, created_at, expires_at, reason, match_id, reporter_session_id, reported_session_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      input.now,
      input.now + limits.reportTtlMs,
      input.reason,
      input.matchId,
      input.reporterSessionId,
      input.reportedSessionId,
    );
    this.revision++;
    return { kind: "recorded" };
  }

  /** Delete every block and report whose `expires_at` is at or before `now`. */
  purgeExpired(now: number): void {
    if (!this.hasSchema()) return;
    this.sql.exec("DELETE FROM blocks WHERE expires_at <= ?", now);
    this.sql.exec("DELETE FROM reports WHERE expires_at <= ?", now);
  }

  /** The earliest `expires_at` of any stored row, or `null` if there is none (feeds the alarm). */
  nextExpiry(): number | null {
    if (!this.hasSchema()) return null;
    const { t } = this.sql
      .exec<{ t: number | null }>(
        "SELECT MIN(t) AS t FROM (SELECT MIN(expires_at) AS t FROM blocks UNION ALL SELECT MIN(expires_at) FROM reports)",
      )
      .one();
    return t;
  }

  private hasSchema(): boolean {
    if (!this.schemaReady) {
      const { n } = this.sql
        .exec<{ n: number }>(
          "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('blocks', 'reports')",
        )
        .one();
      this.schemaReady = n === SAFETY_TABLES.length;
    }
    return this.schemaReady;
  }

  private ensureSchema(): void {
    if (this.hasSchema()) return;
    for (const statement of SCHEMA) this.sql.exec(statement);
    this.schemaReady = true;
  }
}
