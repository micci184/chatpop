# Testing

How chatpop is tested, and what each suite is responsible for (I-23). All suites run in CI
(`.github/workflows/ci.yml`) without secrets and without requests to third-party services.

| Suite | Command | Runs in | Covers |
|---|---|---|---|
| Unit | `pnpm test:unit` | Node | Pure logic: protocol schemas, matching engine, relay, expiry, rate limits, session tokens, Turnstile Siteverify (mocked `fetch`); static log audit of the server sources |
| Components | `pnpm test:client` | happy-dom | React screens and the client state machine with a fake WebSocket; accessibility (axe-core) |
| Integration: Workers | `pnpm test:integration` | workerd (Workers Vitest integration) | Worker routes and the Coordinator Durable Object over real WebSockets: matching races, relay isolation, malformed frames, lifecycle, expiry via `runDurableObjectAlarm`, rate limits, block / report, hibernation restore, capacity at `maxConnections`, full-lifecycle privacy and log audit (I-24) |
| Integration: routing | `pnpm test:integration` | Node + local workerd | The Static Assets router (SPA fallback vs. Worker-first paths), headers of a production build |
| End-to-end | `pnpm test:e2e` | Playwright + Chromium against `vite` dev | Real browsers through the real SPA, Worker and Durable Object |
| End-to-end, Safari's engine (opt-in) | `pnpm test:e2e:webkit` | Playwright + WebKit against `vite` dev | The same specs in WebKit; local only, not in CI (once: `pnpm exec playwright install webkit`) |
| Local load (opt-in) | `pnpm test:load` | Playwright runner + Node WebSockets against `vite` dev | Capacity, pairing and relay with latency percentiles; loopback only, never in CI (docs/operations.md §2) |

`pnpm test` runs every Vitest suite; the E2E suite is separate because it needs a browser, and the load run is
opt-in because it measures rather than checks a single behaviour.

## Component tests (happy-dom)

`tests/unit/client/setup.ts` keeps every component test off the network and independent of the others (CLEAN-16):

- `fetch` is stubbed before each test. `GET /api/online`, which the top page asks for whenever it renders, answers
  503, so the count stays hidden as it does offline; any other request fails the test. A test that needs a
  response stubs `fetch` itself with `vi.stubGlobal`.
- After each test, `localStorage` and `sessionStorage` are cleared and every module-level store is reset
  (`reset*ForTests`, `setBackupFetchForTests(null)`). A new store with a test reset is added there.

## End-to-end tests (Playwright)

`tests/e2e/a11y.spec.ts` also checks accessibility in the real browser (axe with contrast, 320px reflow, 200% text,
visible focus, reduced motion; docs/accessibility.md).

`playwright.config.ts` starts the Vite dev server (`@cloudflare/vite-plugin` runs the Worker and the Durable Object
in workerd on the same origin) on port 5199 with fixed test values from `tests/e2e/env.ts`: a test-only
`SESSION_SECRET` and `PASSPORT_STAMP_SECRET`, and Cloudflare's published "always passes" Turnstile test secret. It
also turns off Wrangler's real `request.cf` lookup (`CLOUDFLARE_CF_FETCH_ENABLED=false`), so every connection comes
from the local placeholder country `US` on every machine (`tests/e2e/passport.spec.ts`). Before starting it applies
the Passport backup migrations to the local D1 (`pnpm db:migrate:local`); `tests/e2e/passport-backup.spec.ts` puts a
backup into that database directly, because turning a backup on or restoring it needs a Turnstile check the Worker
sends to Cloudflare, and the run makes no outside request (those routes are covered in workerd by
`tests/integration/workerd/passport-backup.test.ts`, which gets the same migrations through
`tests/integration/workerd/setup.ts`). It never reuses a running
`pnpm dev`. No `.dev.vars` is needed, and none may exist while the suite runs: Wrangler reads the Worker's
variables only from `.dev.vars` when that file exists (the environment is used only without it), so the server
would sign sessions with another secret than the fixtures. `playwright.config.ts` therefore refuses to start
while `.dev.vars` exists (or `.env` defines `SESSION_SECRET` / `TURNSTILE_SECRET_KEY` / `PASSPORT_STAMP_SECRET`) and says so; move the file
aside for the run. Traces of failed tests are kept (`test-results/`) and uploaded by CI as an artifact.

**WebKit** (`pnpm test:e2e:webkit`, the `webkit` project in `playwright.config.ts`) runs the same specs in Safari's
engine. Two differences are handled in `tests/e2e/fixtures.ts`, and only there: WebKit refuses a `Secure` cookie from
`Set-Cookie` on `http://localhost` (refusing one from a fulfilled response even crashes its network process), so the
session cookie is stored through Playwright instead of the fulfilled header; and, like Safari's default setting, Tab
stops only on text fields, so keyboard tests press `tabKey(page)` (Option+Tab in WebKit). The long-session memory
measurement uses the Chrome DevTools Protocol and runs in Chromium only.

Every user is its own browser context, i.e. its own cookie jar and anonymous session, so a test with several
users is several independent browsers. Tests run one at a time: they share the single Matching Coordinator, and
parallel tests would pair with each other's users.

**No third-party requests.** Each context aborts every request that does not go to the local server and fails
the test if there was any (`tests/e2e/fixtures.ts`). The start flow's two contacts with Cloudflare's challenge
service are replaced in the browser only:

1. the Turnstile script is answered with a stub widget that hands the app the published dummy token;
2. `POST /api/session` is answered by the fixture, after checking it carries that token, with the `Set-Cookie`
   the Worker would send (a token signed with the E2E `SESSION_SECRET`), because the real route would call
   Siteverify.

Everything after that is real: the `GET /api/session` preflight, the WebSocket upgrade with its Origin and session
checks, matching, relay, typing, block / report and every end of a chat. Turnstile and Siteverify themselves are
tested in the unit and Workers suites with a mocked `fetch`; the production build's refusal of test keys in
`tests/integration/routing`.

Scenarios: two browsers match, chat (markup shown as text, never interpreted) and end the chat; a partner closing
the browser; report and block from the chat, after which the blocked pair waits instead of meeting again while a
third user still matches; a second tab taking the session over; six simultaneous starts paired exactly once with
every pair hearing only itself; malformed and forged frames from another browser (binary, non-JSON, unknown event,
wrong state, guessed match id, client-chosen destination, wrong version → `4000`) leaving a running pair untouched.

POP Reactions (`tests/e2e/reactions.spec.ts`, #85): all five kinds both ways, drawn once on each side; rapid
tapping (one sent, visible wait reason, messages unaffected); both sides at once never above the concurrency cap;
scrolling, typing and focus unaffected; cleanup when the chat ends; received reactions off; Reduced Motion; English;
320 / 375 / 390 / 768 / 1440 px; and a long session whose DOM nodes, listeners and heap stay flat (measured with the
Chrome DevTools Protocol, printed as `[REACT-04]`). Set `REACTION_SCREENSHOTS_DIR` to save a screenshot per width.

## Writing deterministic tests

- No real-time sleeps where a clock can be injected (`now` parameters in pure code) or the alarm can be run
  (`runDurableObjectAlarm`, with rows or sessions made due directly).
- Before asserting that nothing arrived, complete a known round trip: a ping the Durable Object answers itself
  (not byte-identical to the auto-responded heartbeat), or in E2E a message the partner is seen to receive. The DO
  handles one frame at a time and each socket delivers in order, so anything sent earlier has arrived by then.
  In the Workers tests this is `TestClient.untilPong()` (or `expectSilent(...clients)`) from
  `tests/integration/workerd/harness.ts`, the one shared harness for clients, sessions, fresh Coordinator
  instances, connecting and pairing; do not copy it into a test file. Wait for the frames that could cause
  something (their ack or relayed message) before the round trip, since two sockets are not ordered with each
  other. Where the ping would itself change what is measured (a frame budget, a cost count) or the effect has
  no reply (a close handler's write), wait for the condition with `vi.waitFor`, or move the deadline inside
  the object (`expireSessionNow`, a limit seam) instead of sleeping.
- Absence checks use distinctive strings (`e2e-forged-text-must-never-arrive`), never short ids such as `m1` that a
  random id could contain.
- Copy is imported from the client's copy modules rather than repeated in selectors, so a wording change does not
  silently weaken a test.
- Protocol frames, JSON texts and `/api/ws?v=` queries use `PROTOCOL_VERSION` (or `WEBSOCKET_QUERY`), never the
  number, so a protocol bump needs no test edits; inside `page.evaluate` pass it in as an argument. Old and unknown
  versions are derived from it (`PROTOCOL_VERSION + 1`) or are fixed old numbers. `protocol-version-literals.test.ts`
  fails on the current version spelled out in any test.
