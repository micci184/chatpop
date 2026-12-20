# Operations

Status: first version (I-24). What has been validated about load, privacy and the operational safeguards, the
limit values and why they are what they are, and the emergency stop procedure. Everything here was validated
locally (workerd through Vitest and the Vite dev server); what needs a deployed environment or an operator decision
is listed in [§7](#7-follow-ups-moved-to-i-34-and-i-35) (moved to I-34 and I-35) and is not claimed as done.

Related: [protocol.md](protocol.md) (wire contract, §9 emergency stop), [architecture.md](architecture.md) (ADRs,
what is stored), [threat-model.md](threat-model.md), [testing.md](testing.md).

## 1. Emergency stop

Use it when the service must stop at once: abuse that the limits do not contain, a suspected vulnerability, an
unexpected bill, or a legal request. It refuses new sessions and connections and ends every open one; nothing is
deleted. Mechanism and wire behaviour: [protocol.md §9](protocol.md#9-emergency-stop).

**Who:** only the operator, or someone acting with the operator's explicit approval for that step, with deploy
rights on the Cloudflare account. AI agents never run these steps themselves (AGENTS.md); they may propose a stop
and prepare the commands, and the deploy skill (`.claude/skills/deploy`, §7 "Stop, roll back, remove") asks for
approval of each one. When there is abuse, a leak or runaway cost, a stop is proposed at once; the operator can
approve it with one word. There is deliberately no HTTP switch.

**Why the stop is fragile until it is committed.** `wrangler.jsonc` commits `"EMERGENCY_STOP": "off"` (the
local-development value) and does not set `keep_vars`. Every deploy that does not pass `--var EMERGENCY_STOP:on`
therefore resets the variable to the committed `off`: a value set in the dashboard or with `--var` is silently
reverted by the next such manual deploy, and the service resumes in the middle of the incident. The deploy workflow
(I-28, docs/deployment.md) always passes `--var EMERGENCY_STOP:<input>`, defaulting to `on`, so it does not fall
back to the committed value; a run with `off` still re-opens the service, hence the freeze. (Before
publication approval the deploy skill passes `--var EMERGENCY_STOP:on` on every deploy, its rule 6; after it, an
ordinary deploy uses the committed value.) A rollback likewise restores the target version's variables, so rolling
back to a version deployed with `off` re-opens the service. Hence the deploy freeze and the commit below.

### Turn it on

1. **Freeze deploys first**: disable the deploy workflow (Actions → Deploy → "Disable workflow", or
   `gh workflow disable deploy.yml`; docs/deployment.md), so no queued or new run can reset the value while you
   stop, and do not run manual deploys or rollbacks (except as in "Rolling back during a stop" below) until step 4
   has landed or the stop is lifted. Any of them could reset the value to `off`.
2. **Stop now** (approval gate). Redeploy the currently deployed commit with the variable overridden. The
   Cloudflare Vite plugin fixes the target environment at build time, so build for the target and deploy that
   build:

   ```bash
   git switch --detach <deployed commit>
   CLOUDFLARE_ENV=<target env> pnpm build   # omit CLOUDFLARE_ENV while there is only the top-level Worker (until I-32)
   pnpm wrangler deploy --var EMERGENCY_STOP:on
   ```

   Setting the variable to `on` in the Cloudflare dashboard has the same effect and the same fragility. Change no
   other setting in the same step. Prefer this redeploy over a rollback while the stop is on (see above).
3. **Verify** from outside (any machine):
   - `GET /api/session` and `POST /api/session` answer `503` with `{"error":"service_unavailable"}`;
   - the landing page shows the "service unavailable" screen when starting (docs/end-and-error-screens.md).

   The deploy restarts the Coordinator Durable Object: open sockets are dropped by that restart, clients see a lost
   connection, and their next `GET /api/session` gets the `503`.
4. **Make it durable**: merge a commit that sets `"EMERGENCY_STOP": "on"` in `wrangler.jsonc` for the target
   (`vars` are not inherited by `env.*` scopes, so set it in the target's own scope once I-32 adds them). From then on
   an ordinary deploy keeps the service stopped, and the freeze can be lifted for fixes. Whether to set `keep_vars`
   instead, so that dashboard values survive deploys, is an operator decision (§7); it is not set today.
5. Record when and why it was turned on (the incident record of I-35; never message bodies or personal data).

Any value other than `off` also stops the service (fail closed), with one log line
`{"event":"emergency_stop_misconfigured","category":"unknown_value"}`. So a typo never leaves the service running,
but it should be corrected to exactly `on`.

### Rolling back during a stop

As in the deploy skill: prefer fixing forward with `pnpm wrangler deploy --var EMERGENCY_STOP:on` over a rollback.
If a rollback is still needed (approval gate):

1. Find the version with `pnpm wrangler deployments list`, and read its `EMERGENCY_STOP` value with
   `pnpm wrangler versions view <version-id>` (both read-only). The value goes into the approval request.
2. If the target's value is `off`, the rollback re-opens the service: it needs the publication approval below, not
   only a rollback approval. Otherwise `pnpm wrangler rollback <version-id>`.
3. Code rolls back; Durable Object data and applied migrations do not. Verify as in step 3 above.

### Turn it off

Re-opening the service needs the operator's publication approval (the deploy skill's publication gate), not only a
deploy approval.

1. Merge a commit that sets `EMERGENCY_STOP` back to `"off"` for the target (reverting step 4), then deploy it the
   usual way (approval gate). Lift the deploy freeze.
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

### Stopping POP Passport alone

POP Passport (PASS-02) has its own switch, so a problem with it never needs the emergency stop. The Worker variable
`PASSPORT_STOP` (`wrangler.jsonc` `vars`, default `"off"`) set to `"on"` stops it: the Worker forwards no connection
country, the Coordinator ignores the join flags and issues no stamp, every `/api/passport` route answers `503` without
touching D1, and chat goes on unchanged. Devices keep their collection and their queued changes, and upload them once
Passport runs again. Any other value also
stops it (fail closed, logged by category). It is changed like `EMERGENCY_STOP`, with deploy rights and the operator's
approval, and an ordinary deploy resets it to the committed value. A build can also leave Passport out altogether with
`PASSPORT.enabled` in `src/config/passport.ts`.

Stamps are signed with the Worker secret `PASSPORT_STAMP_SECRET` (deploy skill, step 4). Without it chat works and no
stamp is issued (logged once per Coordinator start, category `stamp_secret_misconfigured`), and the backup API answers
`503` (logged per request, `passport_backup_failed` / `stamp_secret_misconfigured`). Rotate it only when it may have
been exposed: put the old value in the optional secret `PASSPORT_STAMP_SECRET_PREVIOUS`, then the new one in
`PASSPORT_STAMP_SECRET`. Stamps signed with either are accepted for a backup; backups themselves hold country codes,
not stamps, so they are unaffected. Delete `PASSPORT_STAMP_SECRET_PREVIOUS` once devices have had time to back up
(stamps only on a device without a backup and signed with a removed key can no longer be backed up).

### Stopping translation alone

Translation of received messages (TRANS-02) has its own switch. The Worker variable `TRANSLATION_STOP`
(`wrangler.jsonc` `vars`, default `"off"`) set to `"on"` makes `POST /api/translate` answer `503` before any session
check, budget count or model call; any other value also stops it (fail closed, logged once as
`translation_stop_misconfigured`). Readers then see the original text (on-device translation in supporting browsers is
not affected: it never reaches the server), and chat goes on unchanged. It is changed like `EMERGENCY_STOP`, with
deploy rights and the operator's approval; an ordinary deploy resets it to the committed value. Removing the `AI`
binding has the same effect. Limits: `TRANSLATION` in `src/config/translation.ts` (daily cap 3,000, 30 per session per
minute).

### POP Passport backup (D1)

The optional backup (PASS-03, architecture.md ADR-009) is a Cloudflare D1 database bound as `PASSPORT_DB`.

- **Failure.** If D1 is down, `/api/passport` answers `503` (logged as `passport_backup_failed` with the error class
  only). Chat, matching and stamp collection never use D1 and are unaffected; devices keep their changes queued.
- **Growth.** Bounded by `PASSPORT.backup` (`src/config/passport.ts`): one row per backup (at most one code per
  country and a nickname), at most `maxDevices` token rows per backup, and `maxPassports` backups in total. When the
  cap is reached, new backups get `503 capacity_reached` and `passport_capacity_reached` / `global_cap` is logged;
  existing backups keep working. Raising the cap is a config change, reviewed like the limits (§3).
- **Retention.** Expired tokens and backups unused for `retentionMs` (24 months) are deleted, `purgeBatch` rows at a
  time, whenever a backup is created or restored. With no traffic nothing is deleted, which only delays deletion.
- **Deletion and Time Travel.** A user's deletion removes the rows at once, but D1 Time Travel keeps the database
  restorable to any minute of the last 7 days (Workers Free) or 30 days (Workers Paid). Restore only for disaster
  recovery; a restore brings back deleted backups of that window, which the privacy policy states (#144).
- **Schema changes** are new files in `migrations/passport`, applied to each database before the deploy that needs
  them (docs/deployment.md). Never edit an applied migration.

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
`maxConnections`), `LOAD_MESSAGES` (default 8 per client, below the per-session message rate) and `LOAD_REACTIONS`
(default 3 per client, spaced by `reactionMinIntervalMs`, below the per-session reaction rate). Results are printed
and written to `test-results/load/local-load.json` (git-ignored).

The run: connect `2 × LOAD_PAIRS` clients at once; at capacity, one more must get `server_busy` / `4429`; everyone
joins at once and must end up in disjoint pairs; every client sends its messages in a closed loop (send, wait for
the ack) and must receive exactly its partner's, in order; then every client sends its POP reactions the same way and
must receive exactly its partner's, in order, one `chat.reaction` each; nothing else may arrive; after everyone
disconnects, a new client must be admitted.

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

POP reactions (#85), 2026-12-13, same machine and setup, default tunables (3 reactions per client):

| Measure | Result |
|---|---|
| Reactions relayed | 300, all to the right partner, in order, one `chat.reaction` each; 0 unexpected events |
| Frames per reaction | 1 in (`chat.react`), 2 out (`chat.reacted`, `chat.reaction`): the same as a message |
| `chat.react` → `chat.reacted`, p50 / p95 / max | 54 ms / 64 ms / 68 ms |
| `chat.react` → partner's `chat.reaction`, p50 / p95 / max | 54 ms / 64 ms / 68 ms |
| Whole run (connect, match, messages, reactions) | 3.3 s |

In the browser (`tests/e2e/reactions.spec.ts`, Chromium): after 40 reactions in one chat (20 each way, at the rate
limit), the page had 596 DOM nodes against 600 before, the same 219 event listeners, and 11.9 MB of JS heap against
11.3 MB after garbage collection; no reaction node was left on screen.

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
| Message rate | 10 per 10 s per session | A message per second, sustained over ten seconds, is faster than people type and send chat messages, so conversation is never limited; it bounds what one session can push to its partner. |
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
| POP reactions | ≥ 700 ms apart (the server accepts from 500 ms: 200 ms jitter tolerance) and 5 per sliding 10 s per session, every kind together; at most 3 drawn at once, 1.5 s each | Several quick reactions feel responsive; one session cannot push more to its partner than a short burst. A refusal counts as a violation, so the tolerance keeps honest clients on slow networks from being cut. The drawing cap keeps the screen readable and the DOM bounded (#82–#85, docs/pop-reactions-plan.md §7). |
| Heartbeat | ping every 25 s, lost after 10 s without pong | Auto-responded without waking the object; detects dead connections within ~35 s. |
| Reports | 5 per hour, 20 kept per session, 10,000 kept in total, 30 days | Bounded storage that never refuses a new report (I-21). Retention is a policy decision reviewed in I-31 / I-33. |
| Blocks | 100 per session, for the session's lifetime | Bounded; a session needs that many matches to reach it (I-21). |

Session creation has no rate limit of its own, and none keyed by IP: chatpop deliberately reads no client IP (ADR-002,
threat model). Every session needs a fresh, single-use Turnstile pass; platform-level protection is reviewed and
decided by the operator with the deployment (§7), not kept as application state.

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
  `category`, and none contains a marker, token, session id or match id. The lifecycle provably logs (the Siteverify
  outage and the misconfigured emergency stop lines are asserted present), so the audit cannot pass vacuously.
- **Log audit, static** (`tests/unit/log-audit.test.ts`): in everything bundled into the Worker (`src/server`,
  `src/shared`, `src/config`), every use of `console` is a direct call of the one allowed shape
  `console.<level>(JSON.stringify({ event: "<literal>", category: <fixed label> }))`. A fixed label is a string
  literal, `errorCategory(err)`, `outcome.kind`, or a variable category reviewed and listed in the test with the
  reason all its values are fixed. Indirect access (`console["log"]`, destructuring, aliasing, `globalThis.console`)
  fails too, so a new log statement that could carry data fails the suite.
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
| POP reaction | — | 1 incoming WebSocket message (2 outgoing), at most 5 per 10 s per session; no storage write, no alarm |
| Heartbeat | — | none: auto-responded without waking the object |
| Online count (`GET /api/online`, PRESENCE-01) | 1 per visitor request (answered from the edge cache) | at most 1 request per 30 s per location (cache miss); no timer, no storage |
| POP Passport stamp (PASS-02) | — | none extra: decided inside the relay of a message (at most two attachment writes per side and match, only when a stamp is possible), signed in memory; no storage write, no alarm, no D1 |
| POP Passport backup (PASS-03, opt-in) | 1 per backup request: on, restore, each upload of a new stamp or nickname, each Passport screen visit | none; D1 instead: an upload writes 1 row only when something changed (a repeat writes nothing) and reads a few rows per collected country; create / restore also run a bounded purge (measured below) |
| Translation fallback (TRANS-02, opt-in by both people) | 1 `POST /api/translate` per received message the reader's browser cannot translate on the device | 1 request to the `TranslationBudget` object (1 storage write for the day's count) and 1 Workers AI call (about 20–60 neurons for a chat message at the model's price, so the 3,000-a-day cap stays inside the 10,000 free neurons a day); never the Coordinator |
| Storage | — | a few rows per session (limit state; blocks and reports when used), purged by the alarm |

So usage grows with sessions started and messages sent, not with idle connected time, as long as the Coordinator can
hibernate between messages. The operator compares the counts above, multiplied by the expected daily sessions and
messages, with the current free-tier allowances (Worker requests, Durable Object requests and duration, SQLite storage
rows), and sets the dashboard usage notifications (I-34). The application limits bound traffic per session; they are
not a cap on the bill (threat model).

**Measured locally (QA-01, #106, 2026-12-13).** `tests/integration/workerd/cost.test.ts` counts, in workerd, what one
chat costs the Coordinator (two sessions, join and match, 8 messages each, 3 reactions each, leave, disconnect),
printed as `[QA-01]`:

| Phase | Incoming WebSocket messages (DO requests) | Alarm writes | Storage writes |
|---|---|---|---|
| Join and match (both sides) | 2 | 2 | 0 |
| 16 messages | 16 | 0 | 0 |
| 6 reactions | 6 | 0 | 0 |
| Leave | 1 | 0 | 0 |
| Both disconnect | 0 | 1 | 2 (each session's limit state, once) |

Relaying never touches storage or the alarm; the single alarm is re-armed only when a deadline changes (join,
match, end of the last connection). The test fails if a message or reaction ever writes storage or the alarm.
`GET /api/online` asks the Coordinator at most once per cache window however many visitors ask
(`tests/integration/workerd/online.test.ts`); the edge cache hit rate itself only exists on Cloudflare (§7).

**POP Passport, measured locally (PASS-05, #144, 2026-12-15).** With both switches on for both sides, a chat that
awards two stamps adds no storage write and no alarm write to the relay (`tests/integration/workerd/passport.test.ts`
"cost and storage on the chat path"). The backup API's D1 usage per action, from D1's own `meta`, printed as
`[PASS-05]` by `tests/integration/workerd/passport-backup.test.ts` "cost per action" (a backup of 3–4 countries; the
local database also holds the other tests' rows):

| Action | Queries | Rows read | Rows written |
|---|---|---|---|
| Turn backup on (3 stamps; includes the purge step) | 5 | 12 | 9 |
| Open the Passport screen (read) | 2 | 2 | 0 |
| Upload a new stamp | 3 | 19 | 1 |
| Upload a known stamp (nothing changes) | 3 | 13 | 0 |
| Restore on a new device (includes the purge step) | 7 | 19 | 6 |
| Reissue the phrase | 4 | 6 | 4 |
| Disconnect this device | 2 | 2 | 1 |
| Delete the backup | 3 | 7 | 4 |

Writes match the plan's estimate (§12: about 6 on create, 1 per change). Reads of an upload are higher than the
plan's "about 3" because D1 counts each element the JSON merge walks as a row read, so they grow with the number of
collected countries (at most 249). At 50 reads per upload, the plan's 10,000-user scenario (about 10,000 backup
requests a day) reads about 500,000 rows a day, 10% of the Free daily allowance. The test fails if an action exceeds 8 queries or 10 written rows, or if a
repeated upload writes anything. Usage on Cloudflare itself is measured by the operator (§7).

## 6. Running the checks

| What | Command |
|---|---|
| Everything that runs in CI (includes capacity, wake-up and privacy / log audits) | `pnpm test` |
| End-to-end in real browsers | `pnpm test:e2e` |
| Local load run (opt-in, loopback only) | `pnpm test:load` |

## 7. Follow-ups moved to I-34 and I-35

The parts of I-24 that need a deployed environment, Cloudflare account access or an operator decision were moved by
the operator to I-34 (#34) and I-35 (#35). Each is done only by the operator or with the operator's explicit approval
for that step; AI agents do not run them on their own (AGENTS.md), and nothing here runs from CI or by default.

**Moved to I-34 (#34), monitoring and cost safeguards:**

- Measure Worker, Durable Object and storage usage per chat on staging and compare it with the current allowances (§5).
- Configure usage notifications in the dashboard.
- Review and decide platform-level protection for the service.
- Review what the platform's request logs and analytics retain against the privacy policy (I-31).

**Moved to I-35 (#35), production readiness and incident response:**

- Run the capacity check on the restricted staging environment and decide the production `maxConnections`.
- Observe hibernation eviction and wake-up of the Coordinator on staging.
- Drill the emergency stop on staging following §1, including the deploy freeze, and record the time to take effect.
- Decide on `keep_vars` (§1). How the deploy workflow is paused during a stop is settled in I-28: it is disabled
  (§1 step 1, before the stop itself), its `emergency_stop` input defaults to `on`, and `off` is refused while the
  live deployment is stopped (unless `lift_live_stop` is set) or the stop is committed (docs/deployment.md).
