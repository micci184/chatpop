import {
  limitStateIdleAt,
  type RateLimitConfig,
  type SessionLimitState,
  SessionLimitStateSchema,
} from "../security/rate-limit";

/**
 * Per-session limit state between connections (I-20), in the Coordinator's SQLite storage.
 *
 * While a session has a live connection its limit state lives in that connection's attachment. When the
 * connection ends (close, error, policy violation) the state is saved here, keyed by the internal
 * `sessionId`, so a reload, a second tab or a reconnect continues with the same counters and requeue
 * cooldown instead of resetting them. The next accepted connection of the session takes the row back
 * (and deletes it).
 *
 * A row holds counters and timestamps only — never message text, tokens, cookies or IPs; `sessionId` is
 * the random internal id from the signed cookie, not the cookie itself, and dies with the session. A row
 * is kept only while it still limits something (`limitStateIdleAt`) and never past `sessionExpiresAt`
 * (`purge_at`); the Coordinator's single alarm deletes it then (`purge`, `earliestPurgeAt`). Nothing is
 * written for a state that limits nothing, so idle sessions cost no storage.
 *
 * All calls are synchronous (SQLite-backed Durable Object), so they can run inside a transition.
 */
export class LimitStore {
  constructor(
    private readonly sql: SqlStorage,
    private readonly config: () => RateLimitConfig,
  ) {
    sql.exec(
      `CREATE TABLE IF NOT EXISTS session_limits (
        session_id TEXT PRIMARY KEY,
        purge_at INTEGER NOT NULL,
        state TEXT NOT NULL
      )`,
    );
  }

  /** The saved state of `sessionId`, or `null` (none, past its purge time, or unreadable). */
  peek(sessionId: string, now: number): SessionLimitState | null {
    const rows = this.sql
      .exec<{ purge_at: number; state: string }>(
        "SELECT purge_at, state FROM session_limits WHERE session_id = ?",
        sessionId,
      )
      .toArray();
    const row = rows[0];
    if (!row || row.purge_at <= now) return null;
    try {
      const parsed = SessionLimitStateSchema.safeParse(JSON.parse(row.state));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /** Forget `sessionId`'s saved state (it moved into a live connection's attachment). */
  delete(sessionId: string): void {
    this.sql.exec("DELETE FROM session_limits WHERE session_id = ?", sessionId);
  }

  /**
   * Save `state` for `sessionId` until it limits nothing any more, or the session expires, whichever is
   * first. A state that limits nothing after `now` is not stored (and any older row is removed).
   */
  save(sessionId: string, state: SessionLimitState, sessionExpiresAt: number, now: number): void {
    const idleAt = limitStateIdleAt(state, this.config());
    const purgeAt = idleAt === null ? null : Math.min(idleAt, sessionExpiresAt);
    if (purgeAt === null || purgeAt <= now) {
      this.delete(sessionId);
      return;
    }
    this.sql.exec(
      "INSERT OR REPLACE INTO session_limits (session_id, purge_at, state) VALUES (?, ?, ?)",
      sessionId,
      purgeAt,
      JSON.stringify(state),
    );
  }

  /** Delete every row due at `now`. */
  purge(now: number): void {
    this.sql.exec("DELETE FROM session_limits WHERE purge_at <= ?", now);
  }

  /** The earliest `purge_at`, for the alarm; `null` if nothing is stored. */
  earliestPurgeAt(): number | null {
    const row = this.sql
      .exec<{ at: number | null }>("SELECT MIN(purge_at) AS at FROM session_limits")
      .one();
    return row.at ?? null;
  }
}
