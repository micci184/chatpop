/**
 * Single source of truth for chatpop's numeric limits.
 *
 * Shared by the client (pre-validation, UI hints) and the Worker / Durable Object
 * (enforcement). Values marked "provisional" are initial proposals from plan §7 and
 * will be finalized by load testing (I-24). Enforcement lives in I-20, which owns
 * this file from then on. Change values here only — never hard-code them elsewhere.
 *
 * This module must stay runtime-agnostic (no DOM or Workers-only APIs) because it
 * is compiled into both the SPA and the Worker.
 */
export const LIMITS = {
  /** Maximum chat message length in Unicode code points (plan §7, provisional). */
  messageMaxCodePoints: 500,
  /** Maximum number of line breaks (LF) in one message, against vertical flooding (provisional). */
  messageMaxLineBreaks: 20,
  /** Maximum size of one WebSocket frame in UTF-8 bytes, checked after receipt (plan §7). */
  frameMaxBytes: 8 * 1024,
  /** `chat.send` rate limit per session (keyed by sessionId, not by connection): at most `count` relayed messages per sliding `windowMs` (plan §7, provisional). */
  messageRate: { count: 10, windowMs: 10_000 },
  /**
   * Minimum delay between leaving a queue/chat and the next `queue.join`, per session (plan §7,
   * provisional). Leaving is any exit from `WAITING` or `MATCHED`: cancel, queue timeout, chat end
   * (either side, any reason) or a lost connection.
   */
  requeueCooldownMs: 3_000,
  /**
   * Frames per session that reach the Coordinator (everything except the auto-responded ping): at most
   * `count` per fixed `windowMs`. Frames over it are dropped undecoded; only the first one per window
   * is answered (`rate_limited`). Well above what the client sends (messages + typing) (provisional, I-20).
   */
  frameRate: { count: 40, windowMs: 10_000 },
  /**
   * Non-fatal `error` replies per session: at most `count` per fixed `windowMs`; further errors in the
   * window are not sent, so rejected events cannot be used to flood replies (provisional, I-20).
   */
  errorReplyRate: { count: 10, windowMs: 10_000 },
  /**
   * Protocol violations per session (malformed or rejected events, frames over `frameRate`) tolerated
   * per fixed `windowMs`; reaching `count` ends the connection with `policy_violation` / `4008`
   * (provisional, I-20).
   */
  violationRate: { count: 30, windowMs: 60_000 },
  /**
   * Accepted WebSocket connections per session: at most `count` per fixed `windowMs`; more attempts get
   * `server_busy` + `retryAfterMs` (close `4429`) (provisional, I-20).
   */
  connectRate: { count: 10, windowMs: 60_000 },
  /** How long a session may stay in the waiting queue before `queue.left{reason:"expired"}` (plan §7). */
  queueTimeoutMs: 5 * 60_000,
  /** Anonymous session lifetime (plan §7). */
  sessionTtlMs: 24 * 60 * 60_000,
  /** Maximum concurrent WebSocket connections on the Coordinator DO (plan §7, test value). */
  maxConnections: 100,
  /** `retryAfterMs` sent with `server_busy` when `maxConnections` is reached (provisional, I-20). */
  serverBusyRetryAfterMs: 10_000,
  /** Maximum number of sessions waiting at once; more `queue.join`s get `queue_full` (provisional). */
  queueMaxLength: 100,
  /** `retryAfterMs` sent with `queue_full` (provisional, I-20). */
  queueFullRetryAfterMs: 10_000,
  /** A received `typing: true` expires on the receiver after this long without a refresh (provisional, I-11). */
  typingTtlMs: 5_000,
  /** A client sends `chat.typing` at most once per this interval (provisional, I-11). */
  typingMinIntervalMs: 2_000,
  /**
   * The server forwards at most one `chat.typing` per connection and match per
   * `typingMinIntervalMs - typingIntervalToleranceMs`; excess is dropped silently. The tolerance keeps
   * network jitter from dropping a well-behaved client's trailing `typing: false` (I-11).
   */
  typingIntervalToleranceMs: 500,
  /** Client heartbeat interval for the auto-responded ping frame (provisional). */
  pingIntervalMs: 25_000,
  /** The client treats the connection as lost if no pong arrives within this time (provisional). */
  pongTimeoutMs: 10_000,
  /**
   * `chat.report` limit per session (keyed by sessionId, in the I-20 limit state, so it survives
   * reconnects and new tabs): at most `count` stored reports per sliding `windowMs`; a repeat for the
   * same match is not counted (provisional, I-21).
   */
  reportRate: { count: 5, windowMs: 60 * 60_000 },
  /** How long a report is kept before the expiry alarm deletes it (provisional; reviewed by I-31 / I-33). */
  reportTtlMs: 30 * 24 * 60 * 60_000,
  /**
   * Most reports kept per reporting session; a further report replaces that session's oldest one, so one
   * session can never hold more than this share of the store (provisional, I-21).
   */
  reportMaxPerSession: 20,
  /**
   * Most reports kept at once (all sessions); a further report replaces the oldest one, so a new report is
   * never refused for lack of space (provisional, I-21).
   */
  reportMaxStored: 10_000,
  /**
   * Most blocks one session keeps; a further block replaces that session's oldest one, so blocking
   * never fails and storage stays bounded (I-21). A session needs this many matches to get there.
   */
  blockMaxPerSession: 100,
  /** Upper bound on a Turnstile response token accepted by `POST /api/session`. */
  turnstileTokenMaxLength: 2_048,
} as const;

export type Limits = typeof LIMITS;
