# chatpop architecture

Status: initial version (I-03). Wire format: [protocol.md](protocol.md). Threats: [threat-model.md](threat-model.md).
Plan references: §4, §6, §7 of [implementation-plan.md](implementation-plan.md).

## Overview

```mermaid
flowchart TD
    A[Browser A] -->|HTTPS / WSS| W
    B[Browser B] -->|HTTPS / WSS| W
    subgraph CF[Cloudflare]
        W[Worker + Hono] --> S[Workers Static Assets]
        W --> T[Turnstile Siteverify]
        W --> D[Matching Coordinator Durable Object]
        D --> Q[Waiting Queue]
        D --> P[Active Pairs]
        D --> C[WebSocket Connections]
        D --> R[Minimal operational metadata]
    end
```

- One Worker serves the SPA (Workers Static Assets) and the API under `/api` on a single origin.
- The Worker (Hono) owns HTTP concerns: Origin allow list, Turnstile Siteverify, session cookie, WebSocket upgrade
  checks. It forwards accepted upgrades to the Coordinator DO with an internal `sessionId`.
- The **Coordinator DO** (a single named instance) owns the waiting queue, active pairs and all WebSockets,
  using the WebSocket Hibernation API.

### Code layout

| Path | Responsibility |
|---|---|
| `src/shared/protocol` | Version, heartbeat frames, close codes, decode/encode helpers |
| `src/shared/schemas` | Zod schemas for events, identifiers, text and HTTP bodies |
| `src/shared/types` | Types inferred from the schemas |
| `src/config/limits.ts` | All numeric limits (owned by I-20; values validated in I-24, rationale in docs/operations.md §3) |
| `src/server/routes` | Hono routes (`/api/session`, `/api/ws`) |
| `src/server/session` | Session issuance and validation (I-06) |
| `src/server/durable-objects` | Coordinator DO: transport, attachments, restore (I-07) |
| `src/server/matching` | Queue and pairing logic, message relay routing; pure and unit-testable (I-08, I-09) |
| `src/server/security` | Origin, Turnstile, rate limits, emergency stop (I-19, I-20, I-22) |
| `src/client/features/*` | Session, matching and chat UI; client state machine and connection (I-14–I-18, [client-state.md](client-state.md)) |

`src/shared` and `src/config` are compiled into both the SPA and the Worker, so they must not use DOM-only or
Workers-only APIs.

**Why limits live in `src/config/limits.ts`:** the plan's layout puts limits in `src/config` (next to branding and
theme), which is already shared by both builds; deployers customizing their instance look there
([customization.md](customization.md)). `src/shared`
imports from it, never the other way round.

## Server-side state

| Data | Where | Lifetime |
|---|---|---|
| Per-connection state (below) | WebSocket attachment | Connection |
| Queue order, pair index | In-memory, rebuilt from attachments | Until hibernation / eviction |
| Session: `sessionId` + expiry, HMAC-signed (ADR-007) | The browser's cookie only; no server-side record | `LIMITS.sessionTtlMs` |
| Block records: blocker and blocked `sessionId` (table `blocks`, see "Blocks and reports") | DO SQLite (I-21) | Until the blocking session expires; deleted by the expiry alarm |
| Explicit reports: reason, `matchId`, reporter and reported `sessionId` (table `reports`) | DO SQLite (I-21) | `LIMITS.reportTtlMs` (30 days; retention reviewed in I-31 / I-33); deleted by the expiry alarm |
| Per-session limit state: frame, message, report, reaction, error-reply, violation and connection counters, requeue cooldown (`lastQueueExitAt`) (I-20, reports: I-21, reactions: #82) | The live connection's attachment (`limits`); DO SQLite table `session_limits`, keyed by `sessionId`, between connections | Until it limits nothing any more, never past `sessionExpiresAt` (purged by the expiry alarm) |
| POP Passport per connection: connection country, join flags, stamp decision (PASS-02) | The connection's attachment (`passport`) | Connection |
| POP Passport stamps decided but not yet signed (PASS-02) | In-memory only, for the frame being handled | Milliseconds |
| POP Passport backup, opt-in (PASS-03): random id, optional nickname, set of country codes, SHA-256 of the recovery phrase, times (table `passports`) | Cloudflare D1, binding `PASSPORT_DB` (ADR-009) | Until deleted by the user, or `PASSPORT.backup.retentionMs` (24 months) unused; purged in bounded steps |
| POP Passport signed-in devices: SHA-256 of the sync token, expiry (table `passport_sessions`) | D1 (ADR-009); the token itself only in the device's `__Host-chatpop_passport` cookie | `PASSPORT.backup.syncTokenTtlMs` (180 days, renewed while used); revoked by sign-out, reissue or deletion |
| Message bodies | **Nowhere** | Relayed in memory only |

### Connection attachment

Stored with `ws.serializeAttachment()` (2 KiB limit) and read back with `ws.deserializeAttachment()`.
Contents are restricted to what restoring requires; never message text, cookies, tokens, Turnstile tokens or IPs.
I-07 implements it with a Zod schema and an attachment format version (`ConnectionAttachmentSchema` in
`src/server/durable-objects/connection.ts`); a socket whose attachment fails the schema on restore is closed with `4500`.
Previous formats are still read after a deploy, so sockets that hibernated under the old Worker end the normal way
(their old client gets `unsupported_version`): v7 (before POP Passport) with no country and both Passport flags off,
so no stamp is issued for a chat restored from it; v4 as v5 with `previousPartnerSessionId: null` (UI-08); v3 with
`locale: null` and the removed conversation `language` dropped from the profile; v2 (before the optional profile)
with `profile: null` and `locale: null`.

| Field | Type | Purpose |
|---|---|---|
| `av` | number | Attachment format version |
| `sessionId` | string | Internal session id (also the socket tag) |
| `sessionExpiresAt` | epoch ms | Session expiry enforcement |
| `state` | `IDLE \| WAITING \| MATCHED \| ENDED` | Server-side state |
| `waitingSince` | epoch ms \| null | When the connection joined the queue; queue order after restore (selection itself is random) |
| `queueExpiresAt` | epoch ms \| null | Queue timeout |
| `matchId` | UUID \| null | Current match (`MATCHED`) |
| `partnerSessionId` | string \| null | Partner of the current match (`MATCHED`) |
| `lastMatchId` | UUID \| null | Previous match, for block/report while `ENDED` |
| `lastPartnerSessionId` | string \| null | Partner of `lastMatchId`, so a block or report after the partner left can still name them |
| `profile` | object \| null | The optional top-screen profile (docs/protocol.md "Profile"), while `WAITING` only; handed to the partner in `match.found` and then dropped. Never logged. |
| `locale` | `ja \| en \| ko \| zh-Hans \| zh-Hant` \| null | The display language from `queue.join`, while `WAITING` only: a matching hint (MATCH-01). Never sent to the partner, never logged. |
| `previousPartnerSessionId` | string \| null | While `WAITING` after a chat: that chat's partner (`lastPartnerSessionId` at the join), avoided while anyone else is eligible (UI-08). Never sent, never logged. |
| `limits` | object | The session's rate-limit counters and requeue cooldown (I-20): fixed-window counts, relayed-message, report and reaction times, `lastQueueExitAt`. Numbers only (never which reaction). |
| `passport` | object | POP Passport (PASS-02, "POP Passport stamps" below): `country` (the connection country forwarded by the Worker, or `null`), `collect` / `share` (the flags of the latest accepted `queue.join`), `sentIn` / `decidedIn` (the match in which this side last had a message relayed, and the match whose stamps were decided). Never logged, never sent except the country inside the partner's stamp; not a matching field, so `apply` always keeps the attachment's own copy. |

While `MATCHED`, the partner socket is found through the pair index (sockets with the same `matchId`), and
`partnerSessionId` cross-checks it. When a chat ends, `matchId` / `partnerSessionId` move to `lastMatchId` /
`lastPartnerSessionId`; both are cleared on the next `queue.join` and are gone when the connection closes.
These are internal ids only; they are never sent to any client.

Limit state is per session (plan §7.1): a reload or second tab creates a new connection (ADR-005) that must not reset
counters or the requeue cooldown. It rides in the attachment only while the connection is the session's live one, so it
survives hibernation and is written before anything is sent (like the matching fields). A replacing connection takes it
over directly; when a connection ends otherwise, it is saved to the `session_limits` table (`LimitStore`) and the
session's next connection takes the row back. A row is written only while the state still limits something and is
purged by the expiry alarm (`purge_at`, never after `sessionExpiresAt`); attempts refused by `connectRate` write
nothing. Only counters and timestamps are stored, keyed by the random internal `sessionId` (not the cookie), which dies
with the session.

### Matching (I-08)

`src/server/matching` is a pure engine over an immutable `MatchingState` (records per connection, the queue oldest
first, pairs by `matchId`). Every transition (`join`, `cancel`, `removeConnection`, `restore`) returns the new state,
the connections whose record changed and the events to send; it never touches sockets or storage, and its randomness
(`randomIndex`, `newMatchId`) and clock are injected so tests are deterministic. The Coordinator DO keys the engine by
WebSocket, never by `sessionId`, so ending an old connection cannot touch a newer one of the same session.

- **Only the optional profile.** A connection is its internal `sessionId`, the queue / match fields above and, while waiting, the optional profile the user typed (nickname, age group, region, subdivision) and the display language the client reported. No profile field filters candidates; the display language only orders the preference below. Nothing is inferred (no IP, user agent or location).
- **Random selection** among the eligible waiting connections (Web Crypto, rejection sampling), not FIFO: the time or
  order of joining does not decide who meets whom, so colluding clients cannot target each other or a victim by
  timing their joins. Waiting is bounded by the queue timeout (I-12).
- **Display-language preference** (MATCH-01, `pickPartner` / `pairOverdue`): the joiner draws from the waiters whose
  `LIMITS.matchLocalePreferenceMs` (10 s) is over, else those with its display language, else those without one. If
  every waiter reported another language and is within its window, the joiner waits too. The alarm is armed for the
  first window end while two or more connections wait (`nextPreferenceEnd`), and `pairOverdue` then pairs the overdue
  waiter with anyone eligible; it also runs before every event, so a late alarm changes nothing. The queue thus holds
  at most one connection per display language for 10 s, plus connections excluded from each other.
- **Eligible** means `WAITING`, not past `queueExpiresAt`, still available (the DO: socket `OPEN` and not ended, so a
  waiter whose close event has not run yet is never picked), not the joiner itself, not another connection of the
  same session, and not separated by a block in either direction (`PairExclusion`, supplied by the DO from the
  `blocks` table once per join, I-21). Expired waiters are skipped here and removed with `queue.left{expired}` by
  `expireWaiters` (I-12).
- **Previous partner (UI-08: a soft preference).** A join after a chat remembers that chat's partner
  (`previousPartnerSessionId`) while it waits. Both at the join and in `pairOverdue`, waiters are dropped from the
  eligible set if they are the joiner's previous partner or the joiner is theirs, **unless that leaves nobody**: then
  the two may meet again rather than both waiting until the queue timeout (I-21's reason for not avoiding them, with
  few concurrent users). It is not a block: a user who never wants to meet that person again blocks them, which
  excludes the pair for the blocking session's lifetime. The preference applies before the display-language one, and
  selection stays uniformly random (CSPRNG) among what is left. The field is cleared when the connection is matched,
  cancels, expires or closes.
- **Answers.** An accepted `queue.join` always gets `queue.waiting` first; when a partner is found in the same step,
  both sides then get `match.found` with the same `matchId` (`crypto.randomUUID()`, never reused).
- **Queue cap.** `queue_full` (with `LIMITS.queueFullRetryAfterMs`) applies only to a join that would have to wait
  while `LIMITS.queueMaxLength` connections already wait; a join that can be paired never grows the queue.
- **Atomicity.** The DO applies a transition in one synchronous step: adopt the state, write the attachment of every
  changed socket (both sides of a pair), then send. No `await` happens between reading and writing matching state,
  so no other event can interleave and no connection can be paired twice. Hooks called inside a transition (I-20
  cooldown, I-21 exclusion) must be synchronous.
- **Ending.** When a connection ends, its queue entry is dropped, or its chat ends: the partner becomes `ENDED` with
  `chat.ended{partner_disconnected}` and keeps the match as `lastMatchId` / `lastPartnerSessionId` for block/report.
  See "Chat lifecycle" below for every way a chat ends.
- **Restore.** After a wake-up the queue is rebuilt in `waitingSince` order and a pair is kept only if exactly two
  `MATCHED` attachments share the `matchId` and name each other; any other `MATCHED` side is ended as above. An
  attachment whose fields do not fit its state (`isConsistentRecord`: queue times only while `WAITING`, match and
  partner only while `MATCHED`, last match and partner only and always while `ENDED`) is closed with `4500`. A
  transition that finds a changed socket's attachment unreadable logs the category only and ends that socket.

### Chat lifecycle (I-10)

Every end of a chat is one pure transition, `endChat(state, key, { self, partner })` in
`src/server/matching/engine.ts`, applied by the DO in one synchronous step like any other transition:

| Cause | Entry point | `self` | `partner` |
|---|---|---|---|
| `chat.leave` for the current match | `leave` | `chat.ended{left}` | `chat.ended{partner_left}` |
| Close, error, `session_replaced`, `session_expired` (alarm or frame), invalid attachment | `removeConnection` (DO `endConnection`) | — (connection gone) | `chat.ended{partner_disconnected}` |
| Broken pair found at restore | `restore` | each remaining side: `chat.ended{partner_disconnected}` | |
| `chat.block` during a chat (I-21) | `endChat` | `chat.ended{blocked}`, then `chat.blocked` | `chat.ended{partner_left}` |

- **No half-commits.** `apply` writes every changed attachment before it adopts the new state and sends. A socket
  whose attachment cannot be read or written gets none of the transition's events and is ended at once (`4500`), so
  every OPEN socket's attachment matches memory and a restore never rebuilds a pair that memory already ended. A
  chat partner that is OPEN but not live (unreadable, or marked ended while memory still pairs it) is ended the same
  way on the next `chat.send`.
- **Exactly once.** The pair is removed from the index and both sides leave `MATCHED` in the same step, so a second
  end of the same match finds nothing to end: a second leave, a leave crossing the partner's close or expiry, a late
  close of a socket that already left, a replaced socket's late close and a restore after the end send nothing more.
- **No message after the end.** `relay` and `leave` only act on a `MATCHED` sender's current match, so a `chat.send`
  or `chat.leave` arriving after `chat.ended` is `stale_match` (with `clientMsgId` for `chat.send`). A message the
  server accepted before the end is delivered before `chat.ended`, because the DO handles one frame at a time.
- **ENDED.** Both sides keep `lastMatchId` / `lastPartnerSessionId` (server-side only, never sent) for block/report
  until their next `queue.join` or disconnect. The server never starts a chat on its own: an `ENDED` connection is
  not a candidate until it joins again. `queue.join` from `ENDED` passes through the I-20 cooldown hook; a session that
  expired is closed with `session_expired` (`4401`) and must re-verify before it can search again.

### POP Passport stamps (PASS-02)

The plan is [pop-passport-plan.md](pop-passport-plan.md) §3–§4; the wire contract is protocol.md §5 "POP Passport".

- **Connection country.** The Worker reads `request.cf.country` at the upgrade, only while Passport runs
  (`isPassportRunning`: `PASSPORT.enabled` in `src/config/passport.ts` and the `PASSPORT_STOP` variable), keeps it only
  if `isCountryCode` accepts it, and forwards it in the internal header `X-Chatpop-Connection-Country`. Nothing else of
  `request.cf` and no IP is read. The Coordinator keeps it in the attachment for the connection's lifetime.
- **Decision.** After a relayed `chat.send`, `decideStamps` checks whether a stamp is possible in this match at all (a
  side collects and its partner shares a valid country; neither changes during a chat). If not, nothing is written.
  Otherwise the sender's `sentIn` is set, and when both sides have sent, both get `decidedIn` in the same synchronous
  step; a restore therefore neither loses nor repeats a decision. Each side's attachment is written at most twice per
  match. No storage write, no alarm, no D1 on this path, so `cost.test.ts` still holds.
- **Signing.** `src/server/passport/stamp.ts` signs `p1.<country>.<issuedAt>` with HMAC-SHA-256 and the dedicated
  `PASSPORT_STAMP_SECRET` (constant-time verification; a previous key is accepted during a rotation). Signing is
  asynchronous, so it runs after the frame (`issueStamps`); a stamp is sent only if its receiver is still live and in the
  same match, so none follows `chat.ended`. A missing or short key issues nothing and is logged once (category only).
- **Backup (PASS-03).** Optional, through `/api/passport` (protocol.md §2 "Passport backup API",
  `src/server/routes/passport.ts`, `src/server/passport/backup-store.ts`): a separate route, cookie and database
  (ADR-009). The award path above never touches it.
- **Device.** The SPA keeps the settings and the stamps in `localStorage` (`chatpop.passport`,
  `src/client/features/passport/store.ts`) and sends the flags with each `queue.join`. An edited `localStorage` only
  changes what that browser shows: only verified stamps can ever reach a backup (PASS-03).

### Message relay (I-09)

`relay` in `src/server/matching/relay.ts` is a pure function over the same `MatchingState`: it decides where one
`chat.send` goes and never changes state, so nothing is written to attachments or storage and the text exists only
in the two events it returns (ADR-002).

- **Validation first.** The shared `decodeClientEvent` re-validates every frame on the server (frame size, strict
  schema, `MessageTextSchema`: code points, line breaks, invisible / bidi / control characters). Violations are
  non-fatal errors (`frame_too_large`, `invalid_event`, `message_invalid` with `clientMsgId`); the socket and the
  chat stay open. The text is relayed verbatim, never rewritten.
- **Destination from the server.** The partner comes from the pair index (`pairs.get(matchId)`) and is cross-checked
  against both records (same `matchId`, `partnerSessionId`s naming each other). The client's `matchId` only says
  which match it means; it is not a destination, and no client field can route a message.
- **Authorization.** Protocol §5 rule 1: the sender must be `MATCHED` and name its current match; anything else —
  including an `IDLE`, `WAITING` or `ENDED` sender — is `stale_match` (never `invalid_state`) with the `clientMsgId`.
- **No ghost delivery.** A partner whose socket is not `OPEN` or already ended receives nothing; the sender gets
  `stale_match` as if the send crossed `chat.ended`, which the partner's pending close event then sends. Frames on a
  replaced, expired or closing socket are ignored before decoding, so an old connection can never send into a match.
- **Answers and order.** The partner gets `chat.message`, the sender `chat.ack` (accepted and relayed, not a
  delivery receipt), both with the same server `sentAt`; `clientMsgId` is not forwarded. One frame is handled at a
  time and sends are synchronous, so each side sees a pair's messages in the order the server accepted them.
- **No dedupe.** A client retries only a send the server rejected (nothing was relayed) and never after a reconnect
  (the chat is over), so reusing `clientMsgId` cannot duplicate a message and the server keeps no per-message state.
- **Rate limit.** `LIMITS.messageRate` (per session, sliding window, `rate_limited` with `clientMsgId`) is checked in
  `handleEvent` after the match check (rule 3, I-20); only relayed messages count.

### POP reactions (#82)

`chat.react` follows the message relay: the destination comes from the pair index (`relayReaction`,
`src/server/matching/relay.ts`), a stale match or a partner going away is `stale_match`, and nothing is written but the
reaction's time in the session's limit state (`SessionLimitState.reactions`, the same attachment / `LimitStore` path as
messages, so reloads, second tabs and hibernation keep the count). One limit covers every kind
(`reactionRate` + `reactionMinIntervalMs` less `reactionIntervalToleranceMs` for network jitter, since a refusal
counts as a violation), checked after the match check and before relaying; only relayed reactions
count, and a refusal echoes the `clientReactionId`. The partner receives a fresh server `reactionId` (UUID v4, `newReactionId`) and never the sender's
`clientReactionId`. Reactions are not logged, not kept in the chat, and add no storage writes, alarms or outbound
requests. Client controls and animations: #83; design: [pop-reactions-plan.md](pop-reactions-plan.md).

On the client, one store per match (`src/client/features/reactions/store.ts`) holds what is on screen, outside React
state: a reaction is drawn only on the server's answer (`chat.reacted` for the sender, `chat.reaction` for the
partner), each event once (bounded memory of seen ids), at most `reactionMaxConcurrent` at once (the rest are
dropped, never queued), each removed on `animationend` or a fallback timer. The buttons wait for the same limit as
the server (`aria-disabled` with a visible reason, also after `rate_limited`), never block messages, and keep focus
in the composer. `chat.ended` for the match, unmounting or turning received reactions off removes every node and
timer. Validation (#85): `tests/e2e/reactions.spec.ts` in two browsers, `tests/integration/workerd/reaction.test.ts`
(limits across tabs, reconnects, hibernation; flooding closes with `4008`; no reaction after `chat.ended`) and the
local load run (docs/operations.md §2).

### Expiry and cleanup (I-12)

A Durable Object has exactly one alarm, so every deadline is multiplexed into it. `src/server/matching/expiry.ts`
holds the pure parts, with the clock passed in: `expireWaiters(state, now)` (every `WAITING` connection with
`queueExpiresAt <= now` → `IDLE` + `queue.left{expired}`) and `nextDeadline(sessionExpiries, state)` (the earliest
session expiry of the live connections or `queueExpiresAt` of the waiters in `state`).

- **One alarm, always the earliest deadline.** The DO re-arms the alarm after every accept, close, error, alarm run
  and every frame that changed matching state (relaying changes none, so `chat.send` does not touch storage). Each
  deadline comes from the source its expiry step reads: session expiries from the live attachments (which the alarm
  walks), queue deadlines from the in-memory queue (which `expireWaiters` walks), so a run always clears what armed
  it. Memory is rebuilt from the attachments after hibernation, so a restored waiter keeps its `queueExpiresAt` and
  the stored alarm stays valid. A deadline still due right after a run can only be a broken invariant: it is pushed
  back by `OVERDUE_RETRY_MS` (1 s) and logged by category, never re-armed in the past (no busy loop).
- **An alarm run** handles what is due at that moment, in order: (1) sessions past `sessionExpiresAt` are ended in
  every state with `error{session_expired, fatal}` + close `4401` (a waiter leaves the queue without `queue.left`; a
  chat ends with the partner's `chat.ended{partner_disconnected}`; an `ENDED` side's `lastMatchId` /
  `lastPartnerSessionId` go with its record, and the socket's attachment becomes the ended marker); (2) records memory
  still holds for a socket that is not live (not `OPEN`, ended or unreadable) are swept like a lost connection, so a
  missed close event cannot leave an orphaned queue entry or half pair; (3) expired waiters get `queue.left{expired}`;
  (4) saved limit state past `purge_at` and blocks and reports past `expires_at` are deleted.
  A late, early or repeated alarm is harmless: what is not due stays, what was handled is no longer due.
- **Frames check too.** Every frame first ends its own connection if its session expired and expires every due waiter,
  so answers never depend on alarm timing: an expired waiter is never matched (selection also skips it) or counted
  toward `queue_full`, and a `queue.cancel` crossing the timeout gets `queue.left{expired}` then `invalid_state`.
- **Nothing else grows.** All server state is per connection (memory + attachment) and goes with the connection,
  except saved per-session limit state (`session_limits`, I-20) and the `blocks` / `reports` tables (I-21), all
  bounded. Their deadlines (`purge_at`, `expires_at`) are multiplexed into the same alarm and purged by it (step 4).
  A queue expiry counts as leaving the queue for the requeue cooldown (`apply`).
- **Not detected:** a client that vanished without the edge ever closing its socket. Heartbeats are auto-responded, so
  such a socket stays until the edge closes it or its session expires (24 h). Heartbeat-based sweeping
  (`getWebSocketAutoResponseTimestamp`) would need periodic wake-ups and is left for later if this is seen in practice.

### Opening hours (HOURS-01)

`OPENING_HOURS` (`src/config/opening-hours.ts`) is `null` (always open, the default) or one daily window on a fixed
UTC offset. `openingStatus` (`src/shared/opening-hours.ts`) is pure arithmetic shared by the Worker and the SPA.
The Coordinator asks it inside `queue.join` (`joinContext` → `opensInMs`) and the engine refuses a join outside the
window with `closed` and the time until opening, after the state check and before the cooldown. Nothing else is
gated: sessions, connections, chats in progress and waiters that joined while open go on, so closing time never
cuts a conversation. No state is stored and no timer is added. The client computes the same status from its own
clock only to choose what the landing page shows; a wrong clock at worst leads to a refused join, which the
waiting screen explains.

### Online count (PRESENCE-01)

`MatchingCoordinator.online()` (an RPC method; the Worker calls it from `GET /api/online`, `src/server/routes/online.ts`)
counts the distinct `sessionId`s among the in-memory records whose socket is OPEN. Those records already follow every
connect, replacement (one per session, ADR-005), close, expiry and orphan sweep, and are rebuilt from `getWebSockets()`
once per wake-up (ADR-003), so counting needs no timer, no scan on other paths and no storage. The result is reused for
`ONLINE_REUSE_MS` (10 s) inside the object, and the Worker caches the response for 30 s per location with the Cache
API, so visitor traffic does not reach the object. During an emergency stop nothing is counted (the Worker answers 503
first). Only the total leaves the object.

### Translation (TRANS-02)

Translation of received messages ([translation-plan.md](translation-plan.md)) runs on the reader's side and never in
the Coordinator. The sender's consent is one boolean in the profile (`allowTranslation`, protocol §5), handed over in
`match.found` like the rest of it. The reader's client (`src/client/features/translation`) decides per partner message:
it guesses the language (Chrome's Language Detector where available, else a small script and word check), leaves a
message that is already in the reader's display language or of unclear language alone, translates on the device with
Chrome's Translator API when the pair is already available there, and otherwise calls `POST /api/translate`. The
translation is kept beside the message in page memory, by message key, and never changes the conversation or its
order. The Worker route checks origin, session, body and the `TranslationBudget` Durable Object (one instance, one
storage key for the day's count, session windows in memory) and calls Workers AI through the optional `AI` binding.

### Blocks and reports (I-21)

Both act on the target match of protocol §5 rule 1 (the current match while `MATCHED`, the last one while `ENDED`),
and the other party is always taken from the server's own record (`partnerSessionId` / `lastPartnerSessionId`), never
from the client. They are kept in the Coordinator's SQLite storage by `SafetyStore`
(`src/server/durable-objects/safety-store.ts`), read and written synchronously so blocks can be consulted inside a
matching transition. The tables are created on the first block or report; an object that never had one stores nothing.

**Block** (`chat.block`). The block is stored first; if that fails the event is answered `internal_error` and the chat
goes on. During a chat, `endChat` then ends it (sender `chat.ended{blocked}`, partner `chat.ended{partner_left}`), and
the sender gets `chat.blocked`. Blocking again is idempotent. Matching never pairs two sessions with a block between
them in either direction, for any of their connections (a block is per session, so a reload or second tab does not
lift it).

| `blocks` column | Content |
|---|---|
| `blocker_session_id` | Internal `sessionId` of the blocking session |
| `blocked_session_id` | Internal `sessionId` of the blocked session |
| `created_at` | When the block was stored (epoch ms) |
| `expires_at` | The blocker's `sessionExpiresAt`: after it that `sessionId` can never connect again |

Bound: `LIMITS.blockMaxPerSession` (100) rows per blocker; a further block replaces that session's oldest block, so
blocking never fails. A session needs that many matches to get there.

**Report** (`chat.report`). Stored only on that explicit user action; it does not end the chat. Checks, in order:
a second report by the same session for the same match is acked (`chat.reported`) and changes nothing; over
`LIMITS.reportRate` (5 stored reports per sliding hour per session, the `reports` log of the I-20 limit state, so
reconnecting does not reset it) → `rate_limited` through `reject`, counted as a violation like any limit hit.
Otherwise the row is stored and the sender gets `chat.reported`, which says nothing about any outcome.

Report storage is bounded per reporting session (`LIMITS.reportMaxPerSession`) and in total
(`LIMITS.reportMaxStored`). A report is never refused for lack of space: a new report replaces the reporter's own
oldest report first and, at the total bound, the oldest stored report. Reaching the total bound logs one line
`{event:"report_evicted", category:"store_full"}` so the operator notices.

| `reports` column | Content |
|---|---|
| `id` | Fresh random UUID, the operator's handle for one report (not the `matchId`) |
| `created_at` / `expires_at` | When it was filed; `created_at + LIMITS.reportTtlMs` (30 days; retention reviewed in I-31 / I-33) |
| `reason` | The `ReportReason` enum value the user chose |
| `match_id` | The reported match; ties together reports both sides filed about the same chat |
| `reporter_session_id` | Internal `sessionId` of the reporting session (report-abuse review, one report per match) |
| `reported_session_id` | Internal `sessionId` of the reported session (several reports against one session) |

Not stored, by design: message bodies or any part of the conversation, `clientMsgId`s, free text, session tokens or
cookies, Turnstile tokens, IPs, user agents or any other attribute. A `sessionId` is not a credential (ADR-007) and
links to nothing outside chatpop; after the session expires (24 h) it only groups reports. What a report says is the
reporter's claim: it is not verified and the service does not present it as established.

**Retention and deletion.** Every row is deleted by the single expiry alarm (I-12) once `expires_at` has passed: the
alarm is always armed for the earliest of all deadlines, including the earliest `expires_at` in either table, and a
run deletes everything due. Deleting a single report earlier is a `DELETE FROM reports WHERE id = ?` by the operator.

**Operator access.** There is no HTTP endpoint, route or admin UI for blocks or reports, and the Coordinator answers
nothing but the Worker's internal connect request; the Worker exposes no path to them (tested). Reports are read only
by people who are members of the operator's Cloudflare account with access to its Durable Objects, through the
Cloudflare dashboard's storage viewer for SQLite-backed Durable Objects (the single `MatchingCoordinator` instance),
for example `SELECT id, created_at, reason, match_id, reported_session_id FROM reports ORDER BY created_at`. Access
is governed by Cloudflare account membership and roles, not by chatpop. Who reviews reports, how often, and what
action follows is the moderation workflow (I-33); the privacy and legal review of this data is I-31.

## Architecture decision records

### ADR-001: A single Coordinator Durable Object for the MVP

- **Context.** Matching needs one consistent view of the waiting queue; plan §4.1 and §7 target ≤ 100 concurrent
  connections on the Free plan.
- **Decision.** One named DO instance holds the queue, the pairs and every WebSocket. Matching, transport, lifecycle
  and security stay separate modules so the DO class is only glue.
- **Consequences.** No cross-object coordination, so no double matches from distributed races. All traffic goes through
  one object, which caps throughput and is a single point of failure; I-24 validated it locally at `maxConnections`
  (docs/operations.md §2); the measurement on Cloudflare is I-35. Splitting into a Coordinator plus per-chat Room DOs is the planned scale-out and is **not** built in the MVP. The protocol does not
  depend on the split: `matchId` is already the only chat handle clients see.

### ADR-002: Message bodies are never persisted

- **Context.** chatpop promises that normal conversations are not stored (plan §4.1, §7.2).
- **Decision.** Message text exists only in memory while one `chat.send` is validated and relayed. It is never written
  to DO storage, attachments, logs, analytics or error reports, and no history is replayed. The only exception is an
  explicit user report, whose content and TTL I-21 defines.
- **Consequences.** A reconnecting client cannot recover a conversation; the UI discards it on end. Debugging relies
  on event types, codes and counts, never on bodies. Static and runtime log audits (I-24, docs/operations.md §4)
  fail the test suite if a log statement could carry a body or identifier.

### ADR-003: Hibernation-safe state through attachments

- **Context.** Hibernation evicts in-memory state while sockets stay open (plan §4.1).
- **Decision.** Every state change writes the connection's attachment synchronously in the same turn
  (`serializeAttachment`). On wake, in-memory indices (queue order by `waitingSince`, pairs by `matchId`) are rebuilt
  from `ctx.getWebSockets()`. Heartbeats use `setWebSocketAutoResponse`, so idle pairs do not wake the object.
  Queue timeouts and cleanup use the DO alarm (I-12, "Expiry and cleanup"). Restore validates each attachment; an
  unreadable or inconsistent one (for example a `MATCHED` socket without a partner) is ended — the partner side gets
  `partner_disconnected` and an orphaned socket is set back to `IDLE` or closed.
- **Consequences.** Pairing and ending are done without `await` between reading and writing state, so input/output
  gates cannot interleave another event in the middle. Attachments must stay small and free of personal data.

### ADR-004: Losing a connection ends the chat

- **Context.** Plan §4.1 separates hibernation (connection kept) from disconnects, deploys and failures
  (connection lost).
- **Decision.** Hibernation is invisible to the protocol. Any connection loss — close, error, network failure,
  deploy, DO restart, `session_replaced`, `session_expired` — removes the session from the queue or ends its chat;
  the partner gets `chat.ended{partner_disconnected}`. A new connection starts in `IDLE`. No grace period, no resume.
- **Consequences.** Simple and privacy-preserving (nothing to keep for resumption). A short network blip ends a chat;
  the client says so and offers to search again rather than pretending the chat continues (I-18).

### ADR-005: One active connection per session (newest wins)

- **Decision.** See [protocol.md §7](protocol.md#7-multi-tab-policy-one-active-connection-per-session).
  Sockets are tagged with `sessionId`, so finding older connections is `ctx.getWebSockets(sessionId)`.
- **Consequences.** A reload reconnects immediately; a second tab takes over and the first is told why.

### ADR-006: Strict, versioned, shared schemas

- **Decision.** All frames and HTTP bodies are validated with the same Zod schemas on both sides; objects are strict
  and carry `v`. The server never trusts client-supplied destinations or state: it routes by its pair index and uses the
  echoed `matchId` only to reject stale events.
- **Consequences.** Any wire change bumps `PROTOCOL_VERSION`. The SPA and Worker ship together, so a stale tab is told
  to reload.

### ADR-007: Stateless, HMAC-signed session cookies

- **Context.** Plan §7 needs anonymous sessions that are unguessable, expire after `LIMITS.sessionTtlMs` and are
  verified on the server, without accounts and without a server round trip to storage on every upgrade.
- **Decision.** `POST /api/session` creates a 256-bit `sessionId` from the CSPRNG and returns the cookie value
  `v1.<sessionId>.<expiresAt>.<tag>`, where `tag` is HMAC-SHA-256 over the rest with the `SESSION_SECRET` Worker
  secret (`src/server/session/token.ts`). Verification is strict parsing, a constant-time `crypto.subtle.verify`,
  and `now < expiresAt <= now + sessionTtlMs`. Nothing is stored server-side. `readSession()` in
  `src/server/session` is the only check, used by `GET /api/session` and by the WebSocket upgrade (I-07).
  The `sessionId` is the internal id forwarded to the DO: without the tag it is not a credential.
- **Cookie.** `__Host-chatpop_session`, `Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=<ttl seconds>`.
  The `__Host-` prefix makes browsers enforce `Secure`, `Path=/` and no `Domain`, so another subdomain cannot plant
  or shadow the cookie (cookie tossing / session fixation). `Path=/` is required by the prefix; paths are not a
  security boundary within an origin anyway, and it covers the WebSocket endpoint wherever it lives.
  `SameSite=Strict` keeps the cookie off every cross-site request, including cross-site WebSocket handshakes, in
  addition to the Origin checks. A cookie sent more than once is treated as missing.
- **Origin.** The allow list is the request's own origin (ADR-001: SPA and API share one origin), compared exactly;
  a missing or `null` Origin is rejected (`src/server/security/origin.ts`). Every hostname routed to the Worker
  (including `workers.dev` / preview URLs) is "self"; I-19 (Siteverify hostname) and I-32 (disable `workers.dev`)
  narrow that.
- **Secret.** `SESSION_SECRET` is dedicated to session signing and used for nothing else; only its length is checked
  (≥ 32 characters), so it must come from a CSPRNG (`openssl rand -base64 32`).
- **Human verification.** `POST /api/session` calls a `VerifyHuman` function backed by Turnstile Siteverify
  (I-19, ADR-008). `pnpm preview` serves the production build, which refuses Turnstile test keys, so it cannot
  create sessions with the local `.dev.vars`.
- **Consequences.** A session cannot be revoked before it expires; logout is "drop the cookie", and the emergency
  stop (I-20) still blocks everything. Rotating `SESSION_SECRET` invalidates every session (clients re-verify).
  A missing or short secret makes every session check fail closed (`readSession` throws `SessionSecretError`, with
  or without a cookie): HTTP answers `500 internal_error` and logs only the category
  `session_secret_misconfigured`; the WebSocket upgrade (I-07) closes with `4500`.
- **Local development caveat (unverified).** Chromium and Firefox accept `Secure` and `__Host-` cookies on
  `http://localhost`; Safari/WebKit may not. If the session cookie is not stored in Safari during `pnpm dev`,
  develop in Chromium or Firefox (or serve the dev server over HTTPS); do not weaken the cookie attributes.

### ADR-008: Turnstile Siteverify on session creation

- **Context.** Plan §7 requires a server-side Turnstile check before a session exists (I-19), failing closed, with
  hostname/action checks, no token reuse and no test keys in production.
- **Server.** `src/server/security/turnstile.ts` POSTs `secret`, `response` and a fresh `idempotency_key` (form
  encoded) to `https://challenges.cloudflare.com/turnstile/v0/siteverify` with a 3 s timeout per attempt. A network
  error, timeout, 5xx or `internal-error` is retried once with the same `idempotency_key` (Cloudflare's
  recommendation: the retry cannot count as a second redemption). Only `success: true` with `hostname` equal to the
  request's own hostname and `action` equal to `TURNSTILE_ACTION` (`"start"`, `src/shared/turnstile`) passes.
  Everything else fails closed: when Siteverify itself fails (still unreachable / slow / 5xx after the retry, other
  non-2xx, malformed JSON) the answer is `503 service_unavailable`, an outage for everyone that the user can only
  wait out; `success: false`, reuse and hostname/action mismatches answer `403 turnstile_failed`. Finer reasons stay
  internal. `cdata` is not used: the token is
  already bound to this request by being single-use and posted straight from the widget callback.
- **Replay.** Siteverify rejects reused tokens with `timeout-or-duplicate`, but its redemption check is eventually
  consistent. Each isolate therefore also claims a token's SHA-256 digest in a bounded in-memory map for the token's
  300 s lifetime before calling Siteverify (`TokenReplayGuard`, at most 10,000 entries). It is per isolate and best
  effort: other isolates have their own map, and because a token is claimed before Siteverify sees it (which is what
  closes the concurrent-replay window), a flood of junk tokens can fill the map and evict genuine entries.
  Siteverify's `timeout-or-duplicate` is the real protection. Nothing is persisted. Test secrets (local development only) skip it, because test sitekeys always
  return the same dummy token; use the "spent" test secret from `.dev.vars.example` to see a replay locally.
- **Privacy.** `remoteip` is not sent: Siteverify does not need it and the visitor's IP should not leave the Worker
  for a third party. Tokens, the secret and IPs are never logged; operator logs carry fixed categories only
  (`turnstile_siteverify` + `unavailable` / `invalid_response` / configuration error codes). The privacy policy
  (I-31) must mention that the widget runs Cloudflare's challenge in the browser.
- **Keys.** `TURNSTILE_SECRET_KEY` is a required Worker secret. A missing secret, or a Cloudflare test key
  (`isTurnstileTestKey`) outside a development build on a loopback host, throws `TurnstileSecretError` before any
  network call: `500 internal_error`, logged as `turnstile_secret_misconfigured`. The loopback exception is guarded
  by `import.meta.env.DEV`, which `vite build` folds to `false`, and test-key answers (always `hostname:
  example.com`, no `action`) skip the hostname/action checks only there. `pnpm dev` thus runs the real Siteverify
  code path with the public test keys from `.dev.vars.example`; the former "accept any token" stub is gone.
  `tests/integration/routing/turnstile-build.test.ts` builds the app as `pnpm build` does and checks that the
  exception is compiled out, that the SPA ships no test sitekey, and that a test secret is refused on localhost.
  `import.meta.env.DEV` follows Vite's mode, which follows `NODE_ENV`: a build run with `NODE_ENV=development` (or
  `test`) would keep the exception. Production builds must therefore run with `NODE_ENV` unset or `production`.
  The deploy workflow (I-28, docs/deployment.md) builds with `NODE_ENV=production` and runs `pnpm test`, which
  includes `tests/integration/routing/turnstile-build.test.ts`, before deploying.
- **Client.** The landing page runs the check after consent and the CTA (`src/client/features/turnstile`): the
  explicit-render script loads on demand from `challenges.cloudflare.com` (never proxied), the widget uses
  `appearance: interaction-only`, and its token goes straight to `POST /api/session`. Expiry, timeout, widget
  errors and every failed session request (`turnstile_failed`, `rate_limited`, `service_unavailable`, other)
  show a plain-language alert and a retry button that renders a fresh widget. The sitekey comes from
  `VITE_TURNSTILE_SITE_KEY` at build time; development builds default to the "always passes" test sitekey and
  production builds refuse test sitekeys (no key → "verification unavailable"). Deployed keys are set in I-32.
  `pnpm build` deliberately does not require `VITE_TURNSTILE_SITE_KEY` (CI has no secrets), so a production build
  without it succeeds and only fails closed at runtime. The deploy workflow's guard (I-28,
  `scripts/deploy-guard-rules.ts`) refuses to deploy with the service open unless `VITE_TURNSTILE_SITE_KEY` is set
  and is not a test sitekey; a stopped deploy may omit it.
- **CSP (I-22).** `https://challenges.cloudflare.com` is allowed in `script-src` and `frame-src` only; see
  docs/security-headers.md.

### ADR-009: Cloudflare D1 for the optional POP Passport backup

- **Context.** POP Passport (pop-passport-plan.md) lets a user back up a stamp collection and restore it on another
  device with a recovery phrase, without an account. That data outlives every chat session and must be readable from
  any device, while the chat path (ADR-001) must stay in one Durable Object with no extra storage cost.
- **Decision.** The backup lives in a Cloudflare D1 database (`PASSPORT_DB`, schema in `migrations/passport`), reached
  only through `/api/passport` in the Worker. The Matching Coordinator never reads or writes it, so the chat path keeps
  its cost (`cost.test.ts`) and works unchanged when D1 is down. Every operation is one statement or one `batch()`
  (one transaction); the stamp set is a sorted JSON array in one row, merged by a single `UPDATE` that writes only when
  it adds a country, so concurrent devices lose nothing and repeated uploads write nothing. A counter table kept by
  triggers bounds the number of backups (`PASSPORT.backup.maxPassports`) without counting rows. Expired tokens and
  backups unused past retention are purged a few rows at a time on create and restore (no Cron Trigger).
- **Credentials.** Hashes only (SHA-256 of a 130-bit phrase and a 256-bit token: high-entropy values, so no password
  KDF). No route takes a Passport id, so there is nothing to guess or swap (IDOR). The sync cookie is separate from the
  session cookie and the two are never read by the same route, so no handler holds a chat session and a Passport
  together.
- **Consequences.** A second storage system with its own operator steps: database creation per environment,
  migrations applied before the deploy that needs them (docs/deployment.md), and D1 Time Travel, which keeps deleted
  rows restorable by the operator for its window (7 days on Workers Free, 30 on Paid; stated in the privacy policy,
  #144). The database id is an environment identifier and is never committed (`pnpm check:deploy`,
  `d1-database-id-committed`). Local development and tests use a local SQLite database (`pnpm db:migrate:local`; the
  Workers tests apply the same migrations).

### ADR-010: Workers AI as the server fallback for translation, budgeted in its own Durable Object

- **Context.** Translation (TRANS-02) must work for readers whose browser cannot translate on the device, without
  sending chat text outside Cloudflare, without storing it, and without adding work to the chat path.
- **Decision.** On-device translation first; otherwise Workers AI (`@cf/meta/m2m100-1.2b`) through the Worker, called
  directly (no AI Gateway). A separate `TranslationBudget` Durable Object counts calls: per session per minute in
  memory (lost on eviction, which only resets a minute's window) and per UTC day in one storage key, so the daily cap
  holds across instances and deploys. The Matching Coordinator is never involved (`cost.test.ts`).
- **Consequences.** The `AI` binding is not in the committed `wrangler.jsonc`: it needs a Cloudflare account even in
  local tests, and enabling a paid-per-use product is the operator's decision (docs/deployment.md). Without it
  `/api/translate` answers 503 and readers see the original. The model has one Chinese code, so a Traditional Chinese
  reader may get Simplified output from the server path (accepted, translation-plan §12). One more Durable Object
  class and migration (`v2`).
