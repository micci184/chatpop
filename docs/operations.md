# Operations

Status: first version (I-24). What has been validated about load, privacy and the operational safeguards, the
limit values and why they are what they are, and the emergency stop procedure. Everything here was validated
locally (workerd through Vitest and the Vite dev server); what needs a deployed environment or an operator decision
is listed in [§7 Operator follow-ups](#7-operator-follow-ups) and is not claimed as done.

Related: [protocol.md](protocol.md) (wire contract, §9 emergency stop), [architecture.md](architecture.md) (ADRs,
what is stored), [threat-model.md](threat-model.md), [testing.md](testing.md).

## 1. Emergency stop

Use it when the service must stop at once: abuse that the limits do not contain, a suspected vulnerability, an
unexpected bill, or a legal request. It refuses new sessions and connections and ends every open one; nothing is
deleted. Mechanism and wire behaviour: [protocol.md §9](protocol.md#9-emergency-stop).

**Who:** only someone with deploy rights on the Cloudflare account. There is deliberately no HTTP switch.

### Turn it on

1. Set the Worker variable `EMERGENCY_STOP` to `on` for the deployed Worker, either in the Cloudflare dashboard
   (the Worker's variables settings), or from a checkout of the deployed commit:
   `pnpm exec wrangler deploy --var EMERGENCY_STOP:on`. Do not change any other setting in the same step.
2. A configuration change deploys a new version, which restarts the Coordinator Durable Object. Open sockets are
   dropped by that restart; clients see a lost connection, and their next `GET /api/session` gets the `503`.
3. Verify from outside (any machine):
   - `GET /api/session` and `POST /api/session` answer `503` with `{"error":"service_unavailable"}`;
   - the landing page shows the "service unavailable" screen when starting (docs/end-and-error-screens.md).
4. Record when and why it was turned on (the incident record of I-35; never message bodies or personal data).

Any value other than `off` also stops the service (fail closed), with one log line
`{"event":"emergency_stop_misconfigured","category":"unknown_value"}`. So a typo never leaves the service running,
but it should be corrected to exactly `on`.

### Turn it off

1. Set `EMERGENCY_STOP` back to `off` (or `pnpm exec wrangler deploy --var EMERGENCY_STOP:off`).
2. Verify: `POST /api/session` no longer answers `503`, and a test chat between two browsers works.
3. Clients do not reconnect automatically; users start again from the landing page.

### What is verified locally

| Behaviour | Test |
|---|---|
| `POST` / `GET /api/session` → `503` before any other check; `on` and any unknown value stop, `off` runs | `tests/integration/workerd/session.test.ts` |
| Upgrades get `service_unavailable` + close `4503` without contacting the Durable Object | `tests/integration/workerd/websocket.test.ts` |
| Every open connection (matched, waiting) ends with `service_unavailable` / `4503`, no partner notice | `tests/integration/workerd/rate-limit.test.ts` |
| The same at full capacity (`LIMITS.maxConnections` sockets) | `tests/integration/workerd/validation.test.ts` |
| A misconfigured value is logged by category only, never the value | `tests/integration/workerd/validation.test.ts` |
| The client shows the stop screen and does not reconnect | `tests/unit/client/matching.test.tsx` |

Not verified locally: the time a configuration deploy takes to reach every location, and the restart dropping
sockets. Both are drills on the staging environment (§7).

## 2. Load validation

### What runs where

| Check | Where | When |
|---|---|---|
| Capacity, pairing, relay and wake-up at `LIMITS.maxConnections` | `tests/integration/workerd/validation.test.ts` | Every `pnpm test` and CI |
| Concurrency (simultaneous joins, parallel pairs, a flooding client) | `tests/integration/workerd/concurrency.test.ts` | Every `pnpm test` and CI |
| Local load run: real HTTP upgrades and sockets against the dev stack, with latency percentiles | `pnpm test:load` | Opt-in, on a developer machine; never in CI |

`pnpm test:load` (`playwright.load.config.ts`, `tests/load/`) starts its own Vite dev server (Worker and Coordinator
DO in local workerd, the same stack as the E2E suite) on a fixed loopback port and drives it with raw WebSocket
clients from Node; no browser is used. It refuses any non-loopback target, and there is no option to point it
elsewhere: load is never generated against a deployed environment from this repository. Like `pnpm test:e2e` it
needs no secrets and refuses to start while a `.dev.vars` exists. Tunables: `LOAD_PAIRS` (default: fill
`maxConnections`) and `LOAD_MESSAGES` (default 8 per client, below the per-session message rate). Results are printed
and written to `test-results/load/local-load.json` (git-ignored).

The run: connect `2 × LOAD_PAIRS` clients at once; at capacity, one more must get `server_busy` / `4429`; everyone
joins at once and must end up in disjoint pairs; every client sends its messages in a closed loop (send, wait for
the ack) and must receive exactly its partner's, in order; nothing else may arrive; after everyone disconnects, a new
client must be admitted.

### Recorded result (local)

2026-12-12, Apple silicon laptop (10 cores, 32 GiB), Node 22.20, `vite` dev; three consecutive runs, all passed.

| Measure | Result |
|---|---|
| Clients / pairs | 100 / 50 (`maxConnections` filled) |
| Connection 101 | `server_busy`, close `4429` |
| Pairing | 50 disjoint pairs, nobody unmatched or matched twice |
| Messages relayed | 800, all to the right partner, in order; 0 unexpected events |
| Connect (upgrade → `session.ready`), p50 / p95 | 220–281 ms / 274–286 ms |
| Match (`queue.join` → `match.found`), p50 / p95 | 82–96 ms / 126–146 ms |
| Relay (`chat.send` → `chat.ack`), p50 / p95 | 68 ms / 77–88 ms |
| Whole run | 1.3 s |

How to read it: this proves correctness at the configured capacity (admission, rejection, pairing and relay under
concurrent load), not production latency. The latencies are of a development server with all 100 clients and the
server on one laptop, including Node's own event loop; they are an upper bound for regressions between local runs,
not a figure for users. Throughput of the single Coordinator on Cloudflare is not measured here (§7).

### Hibernation

The Coordinator uses the WebSocket Hibernation API: heartbeat pings are answered by the runtime without waking the
object, and everything a connection needs after a wake-up is in its socket attachment (ADR-003). Validated locally by
emulation (`restoreConnections()`, which rebuilds the queue and the pair index from the attachments as the constructor
does after a real wake-up):

- at full capacity, every one of the 50 pairs keeps relaying to exactly its partner after the rebuild
  (`validation.test.ts`);
- queue, pairs, limits and attachment size limits across a rebuild (`matching.test.ts`, `websocket.test.ts`).

What is lost on a wake-up is memory-only by design: the typing throttle (harmless) and nothing else the protocol
depends on. Real eviction and wake-up by the runtime only happen on Cloudflare (§7).

## 3. Limit values and their rationale

All values live in `src/config/limits.ts` (validated at start-up; bounds: docs/customization.md). They are confirmed
for the initial release with the rationale below. Changing one is a configuration change, but some change client
behaviour (protocol §8).

| Limit | Value | Rationale |
|---|---|---|
| Message length | 500 code points, ≤ 20 line breaks | Room for a chat-length message; bounded so one message cannot fill a screen. 500 code points of 4-byte UTF-8 plus the JSON envelope stay well below the frame limit. |
| Frame size | 8 KiB | Above the largest valid frame (a full message), so a valid client is never cut; anything larger is malformed by construction. |
| Message rate | 10 per 10 s per session | Above a person's typing pace; the load run's closed-loop clients (8 messages as fast as acks return) never reach it. |
| Frame rate | 40 per 10 s per session | Covers the worst case a well-behaved client can send in one window (messages + throttled typing + controls); enforced at start-up by `LimitsSchema`. |
| Error replies / violations | 10 per 10 s / 30 per 60 s | A buggy client gets feedback; a hostile one cannot turn rejections into traffic or keep a socket by misbehaving. |
| Requeue cooldown | 3 s | Product decision: enough to stop rapid partner-cycling, short enough not to be noticed. |
| Queue wait | 5 min | Product decision: a waiting user gets a clear end rather than an indefinite wait. |
| Session lifetime | 24 h | Product decision (anonymous session per day); bounds how long a block or limit state lives. |
| Concurrent connections | 100 | Confirmed for the initial release: validated at capacity (§2), and the Coordinator's own capacity check gives a clean `server_busy` beyond it. Raising it needs a measurement on Cloudflare (§7). |
| Queue length | 100 | Equal to the connection cap, so the queue can never be the tighter limit. |
| Connection attempts | 10 per 60 s per session | A reload, second tab or reconnects stay well inside; a reconnect loop is slowed. |
| `server_busy` / `queue_full` retry | 10 s | Spreads retries when full instead of a synchronized stampede. |
| Typing | sent ≤ 1 per 2 s, expires after 5 s | Keeps the indicator live while bounding traffic (I-11). |
| Heartbeat | ping every 25 s, lost after 10 s without pong | Auto-responded without waking the object; detects dead connections within ~35 s. |
| Reports | 5 per hour, 20 kept per session, 10,000 kept in total, 30 days | Bounded storage that never refuses a new report (I-21). Retention is a policy decision reviewed in I-31 / I-33. |
| Blocks | 100 per session, for the session's lifetime | Bounded; a session needs that many matches to reach it (I-21). |

Session creation has no rate limit of its own, and none keyed by IP: chatpop deliberately reads no client IP (ADR-002,
threat model). Every session costs a fresh, single-use Turnstile pass, and further protection against automated
traffic belongs to platform-level controls that the operator configures with the deployment (§7), not to application
state.

## 4. Privacy validation (message bodies and identifiers)

What is stored is listed in architecture.md ("What is stored where"): per-session limit counters, blocks and reports
(pseudonymous session ids, match id, reason code), and socket attachments (state, ids, counters). Message bodies are
never stored (ADR-002).

Verified by tests that run on every `pnpm test`:

- **Full lifecycle audit** (`tests/integration/workerd/validation.test.ts`): two users go through the real Worker
  (session issue with Turnstile, upgrade, matching, relay, typing, malformed / rejected / too long / stale messages,
  report, block, retention purge, a misconfigured emergency stop, a Siteverify outage), with a distinctive marker in
  the message body, `clientMsgId`, Turnstile token, client IP headers (`CF-Connecting-IP`, `X-Forwarded-For`,
  `X-Real-IP`) and `User-Agent`. Afterwards no marker and no session cookie token is found in any SQL table, the
  key-value storage or any socket attachment; the stored tables are exactly `session_limits`, `blocks`, `reports`;
  a report row has exactly its documented columns; reports and blocks are gone after the retention alarm; and
  Siteverify is never sent the client IP.
- **Log audit, runtime**: every log line of that lifecycle is a single JSON string with exactly `event` and
  `category`, and none contains a marker, token, session id or match id.
- **Log audit, static** (`tests/unit/log-audit.test.ts`): every `console.*` statement in `src/server` has the one
  allowed shape `console.<level>(JSON.stringify({ event: "<literal>", category: <fixed label> }))`, so a new log
  statement that could carry data fails the suite.
- Narrower checks next to the features: relay and connection tests (`relay.test.ts`, `websocket.test.ts`), reports
  (`safety.test.ts`), sessions and Turnstile (`session.test.ts`).

Outside the application's control, and therefore an operator review (§7): the platform's own request logs and
analytics (Workers observability, Logpush), which record request metadata such as IPs independently of the
application's logging.

## 5. Usage against the free tier

The application cannot measure the Cloudflare bill locally; this section gives the method, and the measurement on a
deployed environment is an operator follow-up (§7). Current plan limits and prices are on Cloudflare's pricing pages
and change over time, so they are not copied here.

What generates billable usage, per chat (from the protocol):

| Activity | Worker requests | Durable Object activity |
|---|---|---|
| Open the site | static assets (not Worker invocations under Static Assets routing) | none |
| Start (human check) | 1 `POST /api/session` (+ 1 Siteverify subrequest) | none |
| Connect | 1 `GET /api/session` + 1 upgrade | 1 request to the Coordinator |
| Join, match, leave | — | 1 incoming WebSocket message each |
| Each message sent | — | 1 incoming WebSocket message (relay to the partner is outgoing) |
| Typing | — | at most 1 incoming message per 2 s while typing |
| Heartbeat | — | none: auto-responded without waking the object |
| Storage | — | a few rows per session (limit state; blocks and reports when used), purged by the alarm |

So usage grows with sessions started and messages sent, not with idle connected time, as long as the Coordinator can
hibernate between messages. The operator compares the counts above, multiplied by the expected daily sessions and
messages, with the current free-tier allowances (Worker requests, Durable Object requests and duration, SQLite storage
rows), and sets the dashboard usage notifications (I-34). The application limits bound traffic per session; they are
not a cap on the bill (threat model).

## 6. Running the checks

| What | Command |
|---|---|
| Everything that runs in CI (includes capacity, wake-up and privacy / log audits) | `pnpm test` |
| End-to-end in real browsers | `pnpm test:e2e` |
| Local load run (opt-in, loopback only) | `pnpm test:load` |

## 7. Operator follow-ups

These need a deployed environment, Cloudflare account access or an operator decision. They are not done by I-24 and
belong to the production issues:

1. **Load on Cloudflare (I-35, staging from I-32).** Repeat a capacity run against the restricted staging environment,
   with the operator's approval and only there, to measure the single Coordinator's throughput and latency on the
   platform and to decide whether `maxConnections` can be raised. Generating load against any deployed environment
   is never done from CI or by default.
2. **Real hibernation (I-35).** Observe on staging that an idle Coordinator is evicted and woken with connected
   clients, and that heartbeats do not keep it awake.
3. **Free-tier usage (I-34).** Measure requests, Durable Object usage and storage per chat on staging with the
   dashboard analytics, compare with the current allowances (§5), and configure usage notifications.
4. **Emergency stop drill (I-35).** Turn the stop on and off on staging following §1, and record how long the
   configuration deploy takes to take effect.
5. **Platform-level protection and logs (I-32 / I-34).** Decide on platform rate limiting or bot rules for
   `/api/session` and `/api/ws`, and review what the platform's request logs and analytics retain (IPs) against the
   privacy policy (I-31).
