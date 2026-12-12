import type { ReportReason } from "../../shared/types";

/**
 * Block and report records of the Coordinator DO (I-21), in its SQLite storage. This is the only data
 * the DO persists besides the alarm; docs/architecture.md "Blocks and reports" lists every column.
 *
 * - **blocks**: `(blocker_session_id, blocked_session_id, created_at, expires_at)`. `expires_at` is the
 *   blocker's `sessionExpiresAt`: after it that `sessionId` can never connect again, so the row has no
 *   use. At most `blockMaxPerSession` rows per blocker; a further block replaces the blocker's oldest.
 * - **reports**: `(id, created_at, expires_at, reason, match_id, reporter_session_id,
 *   reported_session_id)`. `id` is a fresh random UUID (the operator's handle for a report), `expires_at`
 *   is `created_at + reportTtlMs`. One report per reporter and match. Bounded per reporter
 *   (`reportMaxPerSession`) and in total (`reportMaxStored`): a new report replaces the reporter's own
 *   oldest first, then the oldest overall, so a report is never refused for lack of space. The
 *   per-session report rate lives in the I-20 limit state (`reportRetryAfterMs`), not here.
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
  readonly reportTtlMs: number;
  readonly reportMaxPerSession: number;
  readonly reportMaxStored: number;
  readonly blockMaxPerSession: number;
}

export interface ReportInput {
  readonly reporterSessionId: string;
  readonly reportedSessionId: string;
  readonly matchId: string;
  readonly reason: ReportReason;
  readonly now: number;
}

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

  /** Whether `reporter` already filed a report for `matchId` (one per reporter and match). */
  hasReport(reporter: string, matchId: string): boolean {
    if (!this.hasSchema()) return false;
    return (
      this.sql
        .exec(
          "SELECT 1 FROM reports WHERE reporter_session_id = ? AND match_id = ?",
          reporter,
          matchId,
        )
        .toArray().length > 0
    );
  }

  /**
   * Store a report. If the reporter already keeps `reportMaxPerSession` reports, its own oldest make
   * room; if the store then still holds `reportMaxStored`, the oldest overall do. Returns how many older
   * reports were replaced to stay within the total (the operator should notice that; per-reporter
   * replacement is routine). The per-session rate (`LIMITS.reportRate`) is the caller's (I-20 limit
   * state), and so is the duplicate check (`hasReport`): the `UNIQUE` constraint only backs it up.
   */
  fileReport(input: ReportInput, limits: SafetyLimits): { readonly evictedGlobally: number } {
    this.ensureSchema();
    const own = this.sql
      .exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM reports WHERE reporter_session_id = ?",
        input.reporterSessionId,
      )
      .one().n;
    if (own >= limits.reportMaxPerSession) {
      this.sql.exec(
        `DELETE FROM reports WHERE rowid IN (
          SELECT rowid FROM reports WHERE reporter_session_id = ? ORDER BY created_at, rowid LIMIT ?
        )`,
        input.reporterSessionId,
        own - limits.reportMaxPerSession + 1,
      );
    }
    const total = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM reports").one().n;
    const evictedGlobally = Math.max(0, total - limits.reportMaxStored + 1);
    if (evictedGlobally > 0) {
      this.sql.exec(
        "DELETE FROM reports WHERE rowid IN (SELECT rowid FROM reports ORDER BY created_at, rowid LIMIT ?)",
        evictedGlobally,
      );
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
    return { evictedGlobally };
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
