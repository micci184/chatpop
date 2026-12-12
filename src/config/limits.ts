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
  /** `chat.send` rate limit per session (keyed by sessionId, not by connection): at most `count` messages per `windowMs` (plan §7, provisional). */
  messageRate: { count: 10, windowMs: 10_000 },
  /** Minimum delay between leaving a queue/chat and the next `queue.join` (plan §7, provisional). */
  requeueCooldownMs: 3_000,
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
   * `chat.report` limit per session (keyed by sessionId, counted from the stored reports, so it survives
   * reconnects and new tabs): at most `count` reports per `windowMs` (provisional, I-21).
   */
  reportRate: { count: 5, windowMs: 60 * 60_000 },
  /** How long a report is kept before the expiry alarm deletes it (provisional; reviewed by I-31 / I-33). */
  reportTtlMs: 30 * 24 * 60 * 60_000,
  /** Most reports stored at once; further reports get `rate_limited` until older ones expire (I-21). */
  reportMaxStored: 10_000,
  /** `retryAfterMs` sent with `rate_limited` while the report store is full (provisional, I-21). */
  reportStoreFullRetryAfterMs: 60_000,
  /**
   * Most blocks one session keeps; a further block replaces that session's oldest one, so blocking
   * never fails and storage stays bounded (I-21). A session needs this many matches to get there.
   */
  blockMaxPerSession: 100,
  /** Upper bound on a Turnstile response token accepted by `POST /api/session`. */
  turnstileTokenMaxLength: 2_048,
} as const;

export type Limits = typeof LIMITS;
