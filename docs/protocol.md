# chatpop protocol (v3)

This document is the contract between the SPA and the Worker / Coordinator Durable Object.
The executable form of it lives in `src/shared` and is the source of truth if the two ever disagree:

| Module | Contents |
|---|---|
| `src/shared/protocol/constants.ts` | `PROTOCOL_VERSION`, API paths, `PING_FRAME` / `PONG_FRAME`, `CloseCode` |
| `src/shared/protocol/errors.ts` | Which error codes are fatal and the close code that follows each |
| `src/shared/protocol/codec.ts` | `decodeClientEvent`, `decodeServerEvent`, `encodeEvent`, `utf8ByteLength` |
| `src/shared/schemas/*` | Zod schemas: identifiers, message text, events, HTTP bodies, enums |
| `src/shared/passport/index.ts` | POP Passport: the stamp format and the `queue.join` flags (§5 "POP Passport") |
| `src/shared/types/index.ts` | TypeScript types inferred from the schemas |
| `src/config/limits.ts` | Every numeric limit (`LIMITS`) |

Background and rationale: [architecture.md](architecture.md). Threats: [threat-model.md](threat-model.md).
Plan references: §4, §6, §7 of [implementation-plan.md](implementation-plan.md).

## 1. Connection sequence

```mermaid
sequenceDiagram
    participant C as Client (SPA)
    participant T as Turnstile widget
    participant W as Worker (Hono)
    participant D as Coordinator DO
    C->>T: render / execute (client state VERIFYING)
    T-->>C: turnstile response token
    C->>W: POST /api/session {turnstileToken}  (Origin checked)
    W->>W: Siteverify, issue session
    W-->>C: 201 {v, sessionExpiresAt} + Set-Cookie (HttpOnly)
    C->>W: GET /api/session  (preflight)
    W-->>C: 200 {v, sessionExpiresAt}
    C->>W: GET /api/ws?v=12  Upgrade: websocket  (Origin + cookie)
    W->>W: validate Origin, version, session, capacity, stop switch
    W->>D: forward upgrade with the internal sessionId
    D-->>C: 101, then session.ready (state IDLE)
    Note over W,C: on rejection: 101, fatal error frame, close 4xxx
    C->>D: queue.join
    D-->>C: queue.waiting {expiresAt}
```

1. **Preflight.** `GET /api/session`. `200` → skip to step 4. `401 session_invalid` → steps 2–3.
   `503 service_unavailable` → show the maintenance message and stop.
2. **Verify.** The client runs Turnstile and gets a one-time response token.
3. **Create session.** `POST /api/session` with the token. On success the server sets the session cookie.
4. **Connect.** Open `wss://<same origin>/api/ws?v=<PROTOCOL_VERSION>`. Browsers send the cookie and `Origin` automatically.
   See "Rejected upgrades" in §2 for how failures are reported.
5. **Ready.** The DO accepts the socket and sends `session.ready`. The server state is `IDLE`.
   The client may send `queue.join` immediately after `open`; frames are processed in order.

The client state `VERIFYING` (plan §6) covers steps 1–4. Any failure there returns the client to `IDLE`.

## 2. HTTP API

All endpoints are same-origin JSON under `/api`. Error bodies are always exactly `{"error": "<HttpErrorCode>"}`
(`HttpErrorBodySchema`) and never contain internals. `Retry-After` (seconds) accompanies 429 and may accompany 503.
Every `/api` response carries `Cache-Control: no-store` and the security headers of docs/security-headers.md.

### `POST /api/session` — create an anonymous session

| | |
|---|---|
| Request headers | `Content-Type: application/json`; `Origin` must equal the app's own origin (see Rules) |
| Request body | `CreateSessionRequestSchema`: `{"turnstileToken": string(1..2048)}`, no other fields |
| Success | `201` `SessionInfoResponseSchema`: `{"v": 9, "sessionExpiresAt": <epoch ms>}` and `Set-Cookie` |
| Cookie | `__Host-chatpop_session`. Opaque, unguessable (256-bit CSPRNG id, HMAC-signed; architecture.md ADR-007), `Path=/; Secure; HttpOnly; SameSite=Strict`, `Max-Age` = `LIMITS.sessionTtlMs / 1000` (seconds). `Path=/` is required by the `__Host-` prefix, which stops other subdomains from planting the cookie. Chromium and Firefox accept `Secure` / `__Host-` cookies on `http://localhost`, so local dev keeps them; Safari may not (see ADR-007). |

Rules:

- Only `POST` creates sessions (no state change on `GET`). The `Origin` check plus `SameSite=Strict` and the JSON
  content type together block cross-site session creation.
- The Origin "allow list" is exactly the origin the request was sent to (SPA and API share one origin, ADR-001).
  Any hostname that reaches the Worker therefore counts as "self", including `*.workers.dev` and preview URLs; what
  limits those is the Siteverify hostname check (I-19) and disabling `workers.dev` / previews for deployments (I-32).
- The Turnstile token is redeemed once at Siteverify (one retry with the same idempotency key after a network
  error, timeout, 5xx or `internal-error`), with the expected hostname (the request's own) and action (`"start"`,
  `TURNSTILE_ACTION`) checked (I-19, architecture.md ADR-008).
  - Rejection, reuse (`timeout-or-duplicate`, or a token this Worker isolate already saw) or a hostname/action
    mismatch → `403 turnstile_failed`, no cookie. The client shows a retry that renders a fresh widget.
  - Siteverify unreachable, slower than 3 s per attempt, answering 5xx / another non-2xx, or malformed →
    `503 service_unavailable`, no cookie (fail closed; an outage, not the user's fault).
  - A missing or test Turnstile secret outside local development → `500 internal_error`.
  - Tokens are never logged or persisted. Only their SHA-256 digests are kept, in Worker memory, for 300 s
    (the replay guard).
- Creating a session replaces any previous session cookie of the browser.
- Checks run in this order: emergency stop (§9), Origin, content type, body, Turnstile. There is no separate
  session-creation rate limit yet: every session needs a fresh single-use Turnstile token, and a per-client limit
  would need a client key such as the IP, which chatpop does not read. Decided in I-24: no application-level
  session-creation limit; further protection is platform-level and configured with the deployment
  (docs/operations.md §3, §7).
  Session responses carry `Cache-Control: no-store`.

| Status | `error` | When |
|---|---|---|
| 400 | `invalid_request` | Body is not valid JSON, fails the schema, or is larger than 4 KiB |
| 403 | `forbidden_origin` | `Origin` missing, `null` or not exactly the app's own origin |
| 403 | `turnstile_failed` | Siteverify rejected the token (or it was reused) |
| 415 | `unsupported_media_type` | Not `application/json` |
| 429 | `rate_limited` | Reserved for a session-creation limit (not sent yet, see Rules) |
| 503 | `service_unavailable` | Emergency stop is on, or Siteverify is unavailable (I-19) |
| 500 | `internal_error` | Server misconfiguration (e.g. no usable `SESSION_SECRET`); no cookie |

### `GET /api/session` — check the current session

`200` `{"v": 9, "sessionExpiresAt": …}` if the cookie holds a valid session, otherwise `401 session_invalid`;
`503 service_unavailable` during an emergency stop (checked first). This is the connection preflight (§1): it lets
the client skip Turnstile while the session is still valid (plan §6: re-search needs a verified session; an expired
one must re-verify) and learn about an emergency stop with a readable status.

### `GET /api/online` — number of anonymous sessions online (PRESENCE-01)

`200` `{"online": <int ≥ 0>, "at": <epoch ms>}` (`OnlineResponseSchema`): the number of anonymous sessions with an open
WebSocket on the Coordinator (waiting, chatting, on the end screen while connected, or just connected), and when it was
counted. Each session counts once (§7); people who only view the landing page are not counted. Only the total exists:
no list, id, profile, locale, region or other breakdown.

- No cookie or session is read; the answer is the same for everyone and carries `Cache-Control: public, max-age=30`
  (the other API headers as usual). The Worker serves it from the edge cache (Cache API, one fixed key) and asks the
  Coordinator only on a miss; the Coordinator reuses its count for 10 s. So the Coordinator is woken at most once per
  30 s per location, whatever the traffic.
- `503 service_unavailable` (no-store) during an emergency stop, checked first (§9).
- `403 forbidden_origin` if an `Origin` header names another origin (a same-origin `GET` sends none); no CORS headers.
- `400 invalid_request` for any query string or body (there are no parameters, and none may bypass the cache).
- Other methods: `404 not_found`.

The count follows the Coordinator's in-memory connections, which every connect, replacement, close, expiry and sweep
already updates and a hibernation wake-up rebuilds once from `getWebSockets()`; only OPEN sockets count, so a socket
whose close event has not run yet is not counted. A client shows nothing (not `0`) when the request fails or `at` is
older than 2 minutes (landing UI: #100).

### Passport backup API (`/api/passport`, PASS-03)

Optional server backup of a POP Passport ([pop-passport-plan.md](pop-passport-plan.md) §5–§7). The chat path never
calls it: when it fails or is stopped, chatting and collecting stamps on the device are unchanged. Schemas:
`src/shared/schemas/passport.ts`.

| Route | Auth | Body | Success |
|---|---|---|---|
| `POST /api/passport` | Turnstile (action `passport`) | `{turnstileToken, stamps, nickname?}` | `201 {phrase, passport}`, sets the sync cookie |
| `GET /api/passport` | sync cookie | — | `200 {passport}` |
| `PATCH /api/passport` | sync cookie | `{stamps?, nickname?}` (at least one; `nickname: null` clears it) | `200 {passport}` |
| `POST /api/passport/restore` | Turnstile (action `passport`) + phrase | `{turnstileToken, phrase, stamps}` | `200 {passport}`, sets the sync cookie |
| `POST /api/passport/recovery` | sync cookie | — | `200 {phrase, passport}`: a new phrase; the old one and every other device are revoked |
| `DELETE /api/passport/session` | sync cookie (optional) | — | `204`, this device signed out (the backup stays) |
| `DELETE /api/passport` | sync cookie | — | `204`, the backup and every credential deleted |

- **State.** `passport` is `{nickname: string | null, stamps: string[]}`: one freshly signed stamp per stored country.
  The server stores country codes, not the stamps a device sent.
- **Stamps** in a body (at most one per country) are verified one by one with `PASSPORT_STAMP_SECRET` (and
  `PASSPORT_STAMP_SECRET_PREVIOUS` during a rotation); only those whose signature checks out are merged, others are
  left out without an error. Merging is a set union: repeating a request changes nothing.
- **Nickname**: `NicknameSchema` (as the profile's); the last accepted write wins. On restore the backup's nickname is
  kept.
- **Recovery phrase**: 26 Crockford base32 characters (130 bits), shown once, as `XXXX-XXXX-…-XX`; case, spaces and
  hyphens are ignored, and `I`/`L`/`O` are read as `1`/`1`/`0` (`normalizeRecoveryPhrase`). The server stores only
  its SHA-256.
- **Sync cookie** `__Host-chatpop_passport`: 256 random bits, `Max-Age` 180 days, `Secure; HttpOnly; SameSite=Strict;
  Path=/`, renewed (same value, new `Set-Cookie`) once less than half of its lifetime is left. Stored only as a hash.
  It is not the session cookie: `/api/session` and `/api/ws` never read it, and these routes never read the session
  cookie. A device that is signed out, expired, revoked by a reissue, or whose backup was deleted gets
  `401 passport_signed_out` and a cookie that clears it.
- **No identifier.** No route takes or returns a Passport id; a backup is found only from the cookie or the phrase.
- **Requests.** Every method but `GET` needs an `Origin` equal to the site's own (`403 forbidden_origin`); a `GET`
  that the browser marks as cross-site (`Sec-Fetch-Site`) is refused the same way. Bodies are JSON
  (`415 unsupported_media_type` otherwise), at most 32 KiB, strict (`400 invalid_request` for unknown fields).
- **Errors.** `403 turnstile_failed`; `403 recovery_failed` for any phrase that matches nothing (malformed, unknown,
  reissued or deleted: one answer); `503 capacity_reached` when the global cap on backups is reached; `503
  service_unavailable` during the emergency stop or while Passport is stopped (before any database access), and when
  the database or the stamp key fails.
- **Limits**: `PASSPORT.backup` in `src/config/passport.ts` (sync-token lifetime, retention of unused backups, devices
  per backup, total backups, purge step).

### `POST /api/translate` — translate one received message (TRANS-02)

Server fallback for translating a partner's message when the reader's browser cannot translate on the device
([translation-plan.md](translation-plan.md)). Called only by a reader whose switch is on, for a partner who allowed
translation (`profile.allowTranslation`, §5 "Profile"); the server does not check that pairing (it has no message to
check it against) and treats every call as one session's request for one text. Schemas: `src/shared/schemas/translation.ts`.

| | |
|---|---|
| Request | `{text, source, target}`: `text` follows the chat-text rules (§3 "Message text"); `source` and `target` are display languages (`ja`, `en`, `ko`, `zh-Hans`, `zh-Hant`, `es`, `fr`, `th`) and differ, and are not the two Chinese scripts (the model has one Chinese) |
| Success | `200 {translation}` (`Cache-Control: no-store`), at most 8 × the message limit in code points |
| Model | Workers AI `@cf/meta/m2m100-1.2b` (`TRANSLATION.model`, `src/config/translation.ts`); both Chinese scripts are sent as `zh`, so a Traditional Chinese reader may get Simplified output |

Checked in this order, each answer an error code only:

1. `Origin` equal to the site's own, else `403 forbidden_origin`; a JSON body, else `415 unsupported_media_type`.
2. `503 service_unavailable` during the emergency stop, while `TRANSLATION_STOP` is not `off` (anything but `on` / `off`
   also stops it and logs `translation_stop_misconfigured`), or when the deployment has no Workers AI binding (`AI`).
3. A valid session cookie, else `401 session_invalid`.
4. A body of at most 8 KiB that matches the schema, else `400 invalid_request`.
5. The `TranslationBudget` Durable Object (unreachable: `503 service_unavailable`): `TRANSLATION.perSessionPerMinute` per session per minute
   (`429 rate_limited`), then `TRANSLATION.dailyCap` for the whole service per UTC day (`429 capacity_reached`).
6. The model; any failure or empty / over-long output is `503 service_unavailable`.

Nothing is stored except the day's count; the text, the translation, the session id and the languages are never
logged or kept. A failure is logged as `{event: "translate_failed", category}` only. The Matching Coordinator is never
involved. The client shows the original whenever translation fails and does not call the server again for
`TRANSLATION.clientBackoffMs`.

### `GET /api/ws?v=12` — WebSocket upgrade

Clients build the URL with `websocketUrl(location)` (`src/shared/protocol`, `WEBSOCKET_QUERY`): exactly
`wss://<host>/api/ws?v=12`, never with extra query parameters, which are rejected (`unsupported_version`, below).

Plain HTTP errors are used only where no legitimate browser client needs to react:

| Status | `error` | When |
|---|---|---|
| 403 | `forbidden_origin` | `Origin` missing or not allowed (Cross-Site WebSocket Hijacking). Nothing is accepted. |
| 426 | `upgrade_required` | Not a WebSocket upgrade request |
| 400 | `invalid_request` | `Sec-WebSocket-Protocol` present: chatpop negotiates no subprotocol and its client never offers one |

#### Rejected upgrades

Browsers do not expose the HTTP status of a failed WebSocket handshake (the client only sees close `1006`), so every
other rejection is delivered **inside** the WebSocket: the Worker (or the DO) accepts the upgrade from an allowed
Origin, sends one fatal `error` frame and closes with the matching code. Nothing else is processed on that socket.

| Condition | `error.code` | Close | Client action |
|---|---|---|---|
| Query is not exactly `?v=<PROTOCOL_VERSION>` (`v` missing, repeated or different, other parameters, other encodings) | `unsupported_version` | `4000` | Reload the app |
| No cookie, unknown, tampered or expired session | `session_invalid` | `4401` | Re-verify (Turnstile), then reconnect |
| `LIMITS.maxConnections` reached, or more than `LIMITS.connectRate` connections of this session (§8) | `server_busy` + `retryAfterMs` | `4429` | Wait `retryAfterMs`, then let the user retry |
| Emergency stop is on | `service_unavailable` | `4503` | Show maintenance; no automatic reconnect |

The rejecting Worker uses a `WebSocketPair` and never contacts the DO, so rejected attempts cost no DO time.
Accepted upgrades are forwarded with only an internal, non-secret `sessionId` (never the cookie value).

Checks run in this order (`src/server/routes/websocket.ts`): Origin (`403`), `Upgrade: websocket` (`426`),
no subprotocol (`400`), emergency stop (§9), `v`, session. The DO, which knows every socket and holds the per-session
limit state, then checks the emergency stop again, the session's connection rate (`LIMITS.connectRate`) and
`LIMITS.maxConnections`, both answered the same way (`server_busy`, close `4429`); the session's own older socket does
not count toward `maxConnections`, because the new one replaces it (§7). A refused attempt leaves the session's live
connection, if any, untouched. No limit is keyed by IP address. A server fault during the upgrade — no usable
`SESSION_SECRET`, or the DO unreachable — is a bare close `4500`. The endpoint is exactly `/api/ws`; it lives under
`/api` so the Static Assets router always runs the Worker for it (`assets.run_worker_first`).

## 3. Frames

- Text frames only, each one JSON object. Binary frames are rejected (`invalid_frame`).
- Maximum frame size: `LIMITS.frameMaxBytes` (8 KiB) of UTF-8, checked by the application after receipt.
- Every frame has `v` (protocol version, currently `3`) and `type`. All objects are **strict**: unknown fields
  are rejected. Field order is irrelevant except for the heartbeat frames.
- Times are integer milliseconds since the Unix epoch (server clock). Durations are integer milliseconds.

### Identifiers

| Name | Format | Generated by | Notes |
|---|---|---|---|
| `matchId` | lowercase UUID v4 | server, per match | Not a destination. Echoed by the client only so the server can reject stale events. Never reused. |
| `clientMsgId` | `[A-Za-z0-9_-]{1,36}` | client, per `chat.send` | Correlates `chat.ack` / `error`. No authority; not forwarded to the partner. |
| `clientReactionId` | `[A-Za-z0-9_-]{1,36}` | client, per `chat.react` | Correlates `chat.reacted` / `error`. No authority; not forwarded to the partner. |
| session token | opaque | server | Cookie only. Never in a frame, body, URL, log or attachment. |
| `sessionId` | opaque | server | Internal. Never sent to clients. The server keeps the partner's `sessionId` for the current and the last match (see architecture.md) so block/report work after a chat ended. |

The partner's identity is never sent to a client in any form.

### Message text (`text`)

Applies to `chat.send` and, defensively, to `chat.message`. The server accepts or rejects text; it never rewrites it.

The rules are implemented once in `findTextProblem` / `MessageTextSchema`:

- 1 to `LIMITS.messageMaxCodePoints` (500) Unicode **code points** (not UTF-16 units, not graphemes).
- At most `LIMITS.messageMaxLineBreaks` (20) line feeds, against vertical flooding. Clients clamp input to the same rule.
- Must contain at least one **visible** character (`VISIBLE_TEXT_CHAR`): not whitespace, not a default-ignorable
  code point (ZWSP, word joiner, U+2061, soft hyphen, Hangul fillers, variation selectors, U+180E, …), not a
  combining mark, not U+2800 BRAILLE PATTERN BLANK. Such characters are still allowed next to visible text.
- Rejected characters:
  - C0 controls except TAB and LF — clients normalize CRLF/CR to LF before sending; DEL and C1 controls (U+007F–U+009F)
  - U+2028 LINE SEPARATOR, U+2029 PARAGRAPH SEPARATOR
  - bidi embeddings and overrides U+202A–U+202E (incl. RLO), isolates U+2066–U+2069,
    deprecated format characters U+206A–U+206F
  - U+FEFF (BOM / ZWNBSP), U+FFF9–U+FFFB, unpaired surrogates
  - all 66 noncharacters (U+FDD0–U+FDEF and U+xFFFE / U+xFFFF in every plane)
  - tag characters U+E0000–U+E007F, except inside a well-formed emoji tag sequence (U+1F3F4, tags, U+E007F —
    subdivision flags), so tags cannot smuggle hidden ASCII
- Allowed on purpose: LRM / RLM / ALM (U+200E, U+200F, U+061C) and ZWJ / ZWNJ — needed for right-to-left
  scripts and emoji, and unable to reorder surrounding text by themselves.
- Clients render text as plain text only (no HTML, no Markdown, no auto-linking in MVP), each bubble isolated with
  `dir="auto"` and `unicode-bidi: plaintext` so remaining bidi characters cannot leak into surrounding UI.

Violations produce `error{code:"message_invalid", rejected:"chat.send", clientMsgId}` when the `clientMsgId` is well formed.

### Heartbeat

The client sends `PING_FRAME` (exactly `{"v":9,"type":"ping"}`) every `LIMITS.pingIntervalMs`.
The DO registers `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME))`,
so the runtime answers `{"v":9,"type":"pong"}` **without waking a hibernated object** and without counting
toward event limits. Auto-response matches byte-for-byte; a differently formatted `ping` still validates and wakes
the DO, which answers `PONG_FRAME` itself. If no pong arrives within `LIMITS.pongTimeoutMs` the client treats the
connection as lost. The server does not sweep sockets by heartbeat in the MVP (it would need periodic wake-ups);
`ctx.getWebSocketAutoResponseTimestamp(ws)` is available if that becomes necessary (architecture.md, I-12).

## 4. State machine

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> VERIFYING: start (client only)
    VERIFYING --> IDLE: verification / connect failed
    VERIFYING --> WAITING: verified, connected, queue.join
    IDLE --> WAITING: queue.join (after cooldown)
    WAITING --> IDLE: queue.cancel → queue.left{cancelled}<br/>timeout → queue.left{expired}
    WAITING --> MATCHED: match.found
    MATCHED --> ENDED: chat.ended (leave, partner left, disconnect, block)
    ENDED --> WAITING: queue.join (after cooldown)
    ENDED --> IDLE: home (client only)
```

- The server is the source of truth. It keeps per-connection state `IDLE | WAITING | MATCHED | ENDED`
  (`SessionStateSchema`). `VERIFYING` exists only in the client (`ClientState`).
- A new connection always starts in `IDLE`. Losing the connection ends any queue entry or chat; the server never
  restores a chat onto a new connection, and the client must not display one as restored.
- No transition starts a new chat automatically after an end (plan §6).
- "Home" is a client-only move; the server stays `ENDED` (keeping `lastMatchId` for block/report) until the next
  `queue.join` or the connection closes.
- Any fatal `error` or close returns the client to `IDLE` (or `VERIFYING` if it must re-verify).

## 5. Events

### Client → server

Rejected events never change state. After decoding (§6), the server authorizes in this fixed order:

1. **Match-scoped events** (`chat.send`, `chat.typing`, `chat.leave`, `chat.block`, `chat.report`, `chat.react`): the target match
   is the current `matchId` if `MATCHED`; for `chat.block` / `chat.report` only, the `lastMatchId` if `ENDED`;
   otherwise there is none. `matchId` ≠ target (or no target) → `stale_match`. These events never get `invalid_state`.
2. **Queue events** (`queue.join`, `queue.cancel`): wrong state → `invalid_state`.
3. **Opening hours** (HOURS-01): `queue.join` outside the daily window → `closed`, with the time until the next
   opening as `retryAfterMs`. Only joins are refused: chats in progress and connections already waiting go on.
   Without a configured window (`OPENING_HOURS` is `null`, the default) the service is always open.
4. **Limits**: cooldown / rate limits → `rate_limited`; queue cap → `queue_full`. Both carry `retryAfterMs`.

Before any of this, every frame that reaches the server counts toward the session's frame budget (§8 "Rate limits");
a frame over it is dropped without being decoded.

| `type` | Payload (besides `v`, `type`) | Allowed in | Effect / answer |
|---|---|---|---|
| `ping` | — | any | `pong` (auto-response) |
| `queue.join` | `profile?` (see Profile below) | `IDLE` or `ENDED`, once `LIMITS.requeueCooldownMs` has passed since the session last left the queue or a chat (§8) | → `WAITING`, `queue.waiting`; if a partner is waiting, both then get `match.found` at once. Within the cooldown (after `queue.left` as well as `chat.ended`) → `rate_limited`. `LIMITS.queueMaxLength` already waiting and no partner available → `queue_full`. |
| `queue.cancel` | — | `WAITING` | → `IDLE`, `queue.left{cancelled}` |
| `chat.send` | `matchId`, `clientMsgId`, `text` | `MATCHED`, current match | Partner gets `chat.message`; sender gets `chat.ack`. Over `LIMITS.messageRate` → `rate_limited` (with `clientMsgId`); only relayed messages count. |
| `chat.typing` | `matchId`, `typing: boolean` | `MATCHED`, current match | Partner gets `chat.typing`. Clients send at most one per `LIMITS.typingMinIntervalMs`; the server forwards at most one per connection and match per `typingMinIntervalMs − typingIntervalToleranceMs` and drops the excess silently (no answer). Also dropped silently if the partner's connection is already closing. Never stored or logged. |
| `chat.leave` | `matchId` | `MATCHED`, current match | Both → `ENDED`: sender `chat.ended{left}`, partner `chat.ended{partner_left}` |
| `chat.block` | `matchId` | `MATCHED` current match, or `ENDED` with `matchId` = last match | Records the block (I-21). If the chat is active: sender `chat.ended{blocked}`, partner `chat.ended{partner_left}`. Then sender `chat.blocked`. Repeating it is acked again. The two sessions are never paired again while the blocking session lives. |
| `chat.react` | `matchId`, `clientReactionId`, `reaction` | `MATCHED`, current match | A POP reaction (`reaction` ∈ `good \| heart \| laugh \| celebrate \| pop`; anything else → `invalid_event`). Partner gets `chat.reaction` with a server `reactionId`; sender gets `chat.reacted` with its `clientReactionId`, which the partner never sees. One limit for every kind: at most `LIMITS.reactionRate` per session and at least `LIMITS.reactionMinIntervalMs` apart (the server accepts `reactionIntervalToleranceMs` less, for network jitter) → else `rate_limited` + `retryAfterMs` + `clientReactionId`, not relayed; only relayed reactions count. A partner already closing → `stale_match`, nothing relayed. Never stored or logged (only its time, in the session's limit state). |
| `chat.report` | `matchId`, `reason` | same as `chat.block` | Records the report (I-21). Sender `chat.reported`. Does not end the chat. A repeat for the same match is acked without storing anything. Over `LIMITS.reportRate` per session → `rate_limited`. Storage is bounded server-side by replacing older reports; it never refuses a report. |

`reason` ∈ `spam | harassment | sexual_content | hate_speech | child_safety | dangerous_or_illegal | other`.
A report stores only the reason, the `matchId`, the two internal `sessionId`s and its times, never any part of the
conversation, and is deleted after `LIMITS.reportTtlMs` (architecture.md "Blocks and reports").

### Profile (optional)

`queue.join` may carry `profile`, the optional top-screen form (`ProfileSchema` in `src/shared/schemas/profile.ts`);
every field is optional and a join without it is valid:

| Field | Values | Use |
|---|---|---|
| `nickname` | 1–16 code points, single line, no surrounding spaces, the chat-text character rules | shown to the partner as plain text |
| `ageGroup` | `20s`, `30s`, `40s`, `50plus` (no group under 20) | shown to the partner |
| `region` | a current ISO 3166-1 alpha-2 code (`COUNTRY_CODES` in `src/shared/geo`, 249 codes), or `other` | shown to the partner |
| `subdivision` | an ISO 3166-2 code that is one of `region`'s main subdivisions (`isSubdivisionOf`, docs/geo-data.md); needs `region`, never with `other` or a country without subdivision data | shown to the partner |
| `allowTranslation` | `true` only (absent means no) | the sender's consent to machine translation of their messages; the partner's client translates them only with it (v12, TRANS-02) |

The conversation-language field (`language`, protocol v2–v4) was removed in v5 (MATCH-01); a profile carrying it is
`invalid_event`. A `subdivision` without a `region`, of another `region`, or not in the dataset is `invalid_event` (v6,
GEO-02). No profile field decides who meets whom. Names are never sent: the client shows each code's name in the
viewer's display language.

`queue.join` may also carry `locale`, the client's display language (`ja`, `en`, `ko`, `zh-Hans`, `zh-Hant`, `es`, `fr`, `th`; anything
else → `invalid_event`). It is a matching hint only. A joiner is paired with a random eligible waiter chosen in this
order: anyone who has already waited `LIMITS.matchLocalePreferenceMs` (10 s), whatever the language; else someone with
the same `locale`; else someone without a `locale` (or anyone, if the joiner sent none). Two connections whose reported
languages differ therefore wait apart, but only until the first one's 10 s are up: then the next join, or the
Coordinator's alarm by itself, pairs it with anyone. So the hint delays nobody by more than that window. `locale` is
kept with the waiting connection only, is never sent to the partner and is never logged or stored.

The server keeps the profile only while the connection is `WAITING` (in memory and the connection attachment), hands it
to the partner in `match.found{partner}` and drops it on matching, cancel or expiry. It is never logged or stored. An
invalid profile makes the whole `queue.join` invalid (`invalid_event`).

### POP Passport (PASS-02)

`queue.join` may carry `passport: { collect?, shareCountry? }` (booleans, both default `false`; `PassportFlagsSchema`
in `src/shared/passport`). `collect`: this user collects stamps. `shareCountry`: this user lets the partner earn the
stamp of this user's connection country. They are independent; neither is needed to chat. They apply from this join
until the next one, so a change (or a withdrawn consent) takes effect from the next `queue.join`. A client never names
a country: an extra field is `invalid_event`.

The connection country is `request.cf.country` at the upgrade, read by the Worker only while Passport runs and only if
it is one of the dataset's ISO 3166-1 codes (`isCountryCode`; anything else, `XX`, `T1` or a missing value, is none).
It is kept with the connection (the attachment) and dropped with it, never logged, stored or sent except inside the
partner's stamp. It is where the network appears to be, which a VPN or travel changes: not nationality or residence.

Once both sides of a match have each had one `chat.send` relayed, the server decides the stamps of that match, once:
a side that collects gets `passport.stamp` for its partner's country if the partner shares a valid one. Never after
`chat.ended`, never twice per match and side, and nothing for a side that does not collect. While Passport is stopped
(`PASSPORT.enabled` off, or the `PASSPORT_STOP` Worker variable `"on"`; docs/operations.md) the flags are ignored and
nothing is issued; chat is unchanged either way.

A stamp is `p1.<country>.<issuedAt>.<tag>` (`tag`: HMAC-SHA-256 with the Worker secret `PASSPORT_STAMP_SECRET`,
base64url): only the format, the country and the issue time, no session, match, partner or Passport identifier. The
client stores it as it is; only the server can make or verify one.

### Server → client

| `type` | Payload | Sent when | Client state after |
|---|---|---|---|
| `pong` | — | answer to `ping` | unchanged |
| `session.ready` | `sessionExpiresAt` | right after accept | `IDLE` |
| `queue.waiting` | `expiresAt` | answer to `queue.join` | `WAITING` |
| `queue.left` | `reason: cancelled \| expired` | answer to `queue.cancel`, or wait reached `LIMITS.queueTimeoutMs` | `IDLE` |
| `match.found` | `matchId`, `partner` (the partner's `profile`, `{}` if none) | pairing done (both sides) | `MATCHED` |
| `chat.message` | `matchId`, `text`, `sentAt` | partner's message | unchanged |
| `chat.ack` | `matchId`, `clientMsgId`, `sentAt` | own message accepted and relayed (**not** a delivery or read receipt) | unchanged |
| `chat.typing` | `matchId`, `typing` | partner's typing state; `true` expires after `LIMITS.typingTtlMs` on the receiver; cleared on `chat.ended` | unchanged |
| `chat.ended` | `matchId`, `reason: left \| partner_left \| partner_disconnected \| blocked` | chat over | `ENDED` |
| `chat.blocked` | `matchId` | block recorded | unchanged |
| `chat.reported` | `matchId` | report accepted (implies nothing about outcome) | unchanged |
| `chat.reacted` | `matchId`, `clientReactionId`, `reaction`, `sentAt` | own `chat.react` accepted and relayed (not a delivery receipt); the client draws its own reaction now | unchanged |
| `chat.reaction` | `matchId`, `reactionId` (UUID v4, server-generated, one per relayed reaction), `reaction`, `sentAt` | partner's reaction; draw each `reactionId` once. None follows `chat.ended` | unchanged |
| `passport.stamp` | `matchId`, `stamp` | POP Passport: once both sides have sent in this match, to a side that collects, when the partner shares a valid connection country (§5 "POP Passport"). At most one per match and side; none after `chat.ended` | unchanged |
| `error` | `code`, `fatal`, optional `rejected`, `clientMsgId` (only for `chat.send`), `clientReactionId` (only for `chat.react`), `retryAfterMs` | see §6 | unchanged, or `IDLE` if `fatal` |

Being blocked is reported to the blocked side as `partner_left`, so blocking cannot be detected or retaliated against.
A partner whose connection closed, errored, was replaced or expired is reported as `partner_disconnected`.

### Ordering and races

The DO processes frames one at a time per object, so each event sees a consistent state. Expected races:

- `queue.cancel` crossing `match.found`: the cancel is rejected with `invalid_state` (rule 2); the client is
  `MATCHED` and may send `chat.leave`.
- `chat.send` / `chat.typing` / `chat.leave` crossing `chat.ended`: rejected with `stale_match` (rule 1, with
  `clientMsgId` for `chat.send`); the client marks the message unsent.
- `chat.typing` while the partner's connection is already closing: dropped silently (typing is ephemeral);
  `chat.ended{partner_disconnected}` follows when the close is processed. No `chat.typing` follows `chat.ended`.
- `chat.send` while the partner's connection is already closing (its close not yet processed): rejected with
  `stale_match` (with `clientMsgId`) and nothing is delivered; `chat.ended{partner_disconnected}` follows when the
  close is processed. A partner connection whose server-side state is unreadable is ended at once (close `4500`):
  the sender gets `chat.ended{partner_disconnected}`, then `stale_match` for the send.
- `chat.react` crossing `chat.ended` (leave, block, partner's close): `stale_match`, nothing relayed; the sender draws
  nothing (it draws only on `chat.reacted`). No `chat.reaction` follows `chat.ended` on either side.
- `chat.block` crossing `chat.ended`: accepted, because `lastMatchId` is the target.
- `chat.leave` crossing the partner's `chat.leave`, close, replacement or session expiry: the chat has already ended
  (the leaver got `chat.ended{partner_left}` or `{partner_disconnected}`), so the leave is `stale_match`. Each side
  receives `chat.ended` at most once per match; a late close after a leave sends the partner nothing more.
- A message accepted before a `chat.leave` is delivered before the partner's `chat.ended`; no `chat.message` follows
  `chat.ended` on either side.
- `queue.join` sent twice: the second gets `invalid_state`.
- Two `queue.join`s at the same time: processed one after the other; the second pairs with the first. Pairing
  updates both sides in one step, so a connection is never in two matches and never matched with itself or with
  another connection of its own session.
- The partner is chosen uniformly at random among the waiting connections that may be paired (architecture.md
  "Matching"), so join order and timing do not decide who meets whom.

## 6. Errors

`error` frames (`ErrorEventSchema`). Non-fatal errors drop the offending event only.

| `code` | Fatal | Meaning / client action |
|---|---|---|
| `invalid_frame` | no | Binary, not JSON, or not an object |
| `frame_too_large` | no | Over `LIMITS.frameMaxBytes` |
| `unsupported_version` | **yes** → close `4000` | `v` ≠ server version. Reload the app. |
| `unknown_event` | no | `type` is not a client event |
| `invalid_event` | no | Schema violation (missing / extra / mistyped field, bad id) |
| `message_invalid` | no | `text` breaks the text rules; carries `clientMsgId` |
| `invalid_state` | no | Queue event not allowed in the current state (§5 rule 2) |
| `stale_match` | no | `matchId` is not the target match (§5 rule 1) |
| `rate_limited` | no | Limit hit; retry after `retryAfterMs` (required). Without `rejected` when the frame was dropped undecoded (frame budget, §8). |
| `queue_full` | no | Too many sessions waiting; retry after `retryAfterMs` (required) |
| `closed` | no | `queue.join` outside the opening hours (HOURS-01); the service opens after `retryAfterMs` (required) |
| `internal_error` | no | Unexpected failure while handling one event |
| `unsupported_version` | **yes** → `4000` | Version mismatch (frame or upgrade URL). Reload the app. |
| `policy_violation` | **yes** → `4008` | Repeated malformed or rejected events (`LIMITS.violationRate`, §8). Show a notice; reconnect only on user action. |
| `session_replaced` | **yes** → `4009` | Another connection of the same session took over (§7). Do not reconnect automatically. |
| `session_invalid` | **yes** → `4401` | No valid session at upgrade time. Re-verify (Turnstile), then reconnect. |
| `session_expired` | **yes** → `4401` | Session TTL passed while connected. Re-verify, then reconnect. |
| `server_busy` | **yes** → `4429` | Capacity reached or too many connections of this session (`LIMITS.connectRate`) at upgrade time; `retryAfterMs` (required). |
| `service_unavailable` | **yes** → `4503` | Emergency stop. Show a maintenance message; do not reconnect automatically. |

Non-fatal error replies are capped per session (`LIMITS.errorReplyRate`, §8): beyond the cap the offending event is
still rejected, but no `error` frame is sent. A well-behaved client never gets near it.

`fatal` is fixed per code (`FATAL_ERROR_CLOSE_CODES`) and `retryAfterMs` is present exactly for `rate_limited`,
`queue_full`, `closed` and `server_busy`; the schema rejects other combinations. `rejected` names the client event type when it
was recognizable; `clientMsgId` is echoed for `chat.send` and `clientReactionId` for `chat.react` when well formed.

A missing or non-numeric `v` is a malformed event (`invalid_event`), not a version mismatch; only a numeric `v`
other than `PROTOCOL_VERSION` is `unsupported_version`.

### Close codes and client behaviour

| Close | Preceded by | Client behaviour |
|---|---|---|
| `1000` | — | Normal close (usually client-initiated) |
| `1006` / other non-4xxx | — | Connection lost (network, deploy, DO restart). Chat or queue is over; show it as ended and offer to search again. Reconnect only on user action, after a `GET /api/session` preflight. |
| `4000`, `4008`, `4009`, `4401`, `4429`, `4503` | the fatal `error` above | As in the error table |
| `4500` | nothing (the server may be unable to send) | Same as connection lost |

Close reasons are short codes, never details. The client never auto-reconnects in a loop: at most one automatic
retry, after `retryAfterMs` when given, then it waits for the user.

## 7. Multi-tab policy: one active connection per session

Tabs of one browser share the session cookie. The server allows **one** active WebSocket per session; the
**newest connection wins**:

1. The DO accepts the new socket with the session's tag (`ctx.acceptWebSocket(ws, [sessionId])`).
2. Every other socket with that tag gets `error{code:"session_replaced", fatal:true}` and is closed with `4009`.
3. Whatever the old socket was doing ends as if it had disconnected: removed from the queue, or the chat ends
   and the partner receives `chat.ended{partner_disconnected}`.
4. The new connection starts in `IDLE`.

Rationale: a reload or a lost network must be able to reconnect immediately even if the old socket's close has not
been observed yet. Clients should not reconnect automatically after `session_replaced` (that would ping-pong between
tabs); they show "chatpop is open in another tab".

## 8. Expiry and time limits

| Limit | Value (`LIMITS`) | On expiry |
|---|---|---|
| Waiting in queue | `queueTimeoutMs` (5 min) | `queue.left{expired}` → `IDLE` (driven by the DO alarm, I-12). A `queue.cancel` crossing the timeout gets `queue.left{expired}`, then `error{invalid_state}`. |
| Session | `sessionTtlMs` (24 h) | `error{session_expired, fatal}` + close `4401`; partner gets `partner_disconnected`. HTTP calls return `401 session_invalid`. |
| Typing indicator | `typingTtlMs` | Receiver clears it locally (also on a partner message, `typing:false` and `chat.ended`); the server keeps no typing state to expire |
| Requeue cooldown | `requeueCooldownMs` (3 s) | Starts whenever the session leaves `WAITING` or `MATCHED`: `queue.cancel`, queue timeout, any end of a chat (both sides, every reason), a closed or replaced connection. `queue.join` before it → `rate_limited` + `retryAfterMs`. Counted per session, so it survives a new tab or reconnect. |
| Heartbeat | `pingIntervalMs` / `pongTimeoutMs` | Client treats the connection as lost |
| Stored report | `reportTtlMs` (30 days; retention reviewed in I-31 / I-33) | Deleted by the DO alarm (server-side only, nothing is sent) |
| Block | the blocking session's `sessionExpiresAt` | Deleted by the DO alarm; the two sessions may then meet again only if the blocked one still exists |

### Rate limits and resource caps (I-20)

Enforced by the Coordinator per session (keyed by the internal `sessionId`, never by connection or IP), so a reload,
second tab or reconnect continues with the same counts; they also survive hibernation. Values: `src/config/limits.ts`;
rationale and validation: docs/operations.md §3 (I-24).

| Limit | Value (`LIMITS`) | Over it |
|---|---|---|
| Frames reaching the server (all but the byte-identical `ping`) | `frameRate` (40 per 10 s, fixed window) | Frame dropped undecoded; the first one per window is answered `rate_limited` + `retryAfterMs` (no `rejected`), the rest silently. Each counts as a violation. |
| Relayed messages | `messageRate` (10 per 10 s, sliding window) | `chat.send` → `rate_limited` + `retryAfterMs` + `clientMsgId`; not relayed |
| Relayed POP reactions (all kinds together) | `reactionRate` (5 per 10 s, sliding window) and `reactionMinIntervalMs` (700 ms between two; accepted from 500 ms with `reactionIntervalToleranceMs` 200 ms for jitter) — provisional | `chat.react` → `rate_limited` + `retryAfterMs` + `clientReactionId`; not relayed. Clients wait the full `reactionMinIntervalMs` |
| Stored reports (I-21) | `reportRate` (5 per hour, sliding window); a repeat for the same match is acked and not counted | `chat.report` → `rate_limited` + `retryAfterMs`; not stored |
| Non-fatal `error` replies | `errorReplyRate` (10 per 10 s) | Further errors in the window are not sent (the event is still rejected) |
| Violations: malformed or rejected events (`invalid_frame`, `frame_too_large`, `unknown_event`, `invalid_event`, `message_invalid`, `invalid_state`, `stale_match`, `rate_limited`) and dropped frames | `violationRate` (30 per 60 s) | `error{policy_violation, fatal}` + close `4008`. `queue_full`, `closed` and `internal_error` do not count. |
| Accepted connections | `connectRate` (10 per 60 s) | Upgrade refused: `server_busy` + `retryAfterMs`, close `4429` |
| Open connections (all sessions) | `maxConnections` (100) | Upgrade refused: `server_busy`, close `4429` |
| Waiting sessions | `queueMaxLength` (100) | `queue.join` → `queue_full` |
| Frame size / message length | `frameMaxBytes` / `messageMaxCodePoints`, `messageMaxLineBreaks` | `frame_too_large` / `message_invalid` (§3) |

These limits protect the service; they are **not** a hard cap on the operator's Cloudflare bill (plan §7.1). They do
not replace Cloudflare's own per-location protections either: chatpop relies on neither alone.

A `matchId` dies when its chat ends. It is still accepted for `chat.block` / `chat.report` while the session is
`ENDED` with that `lastMatchId`, and never after the next `queue.join` or a reconnect (a known limitation: blocking
or reporting is impossible after a reload, see threat-model.md).

## 9. Emergency stop

When the operator turns the emergency stop on:

- `POST /api/session`, `GET /api/session`, `GET /api/online` and every `/api/passport` route return
  `503 service_unavailable`.
- Upgrades are accepted only to send `error{code:"service_unavailable", fatal:true}` and close with `4503` (§2).
- Every open socket gets `error{code:"service_unavailable", fatal:true}` and is closed with `4503`.
  Clients do not reconnect automatically.

Mechanism: the Worker variable `EMERGENCY_STOP` (`wrangler.jsonc` `vars`, default `"off"`; unset or `"off"` runs the
service, any other value stops it, fail closed). Only someone with deploy rights on the Cloudflare account can change it: set it to
`"on"` for the deployed Worker (dashboard variables, or `wrangler deploy --var EMERGENCY_STOP:on`) and back to `"off"`
to resume. An ordinary deploy resets it to the committed value, so a stop is made durable by a commit and other deploys
are frozen meanwhile: the procedure is docs/operations.md §1. No HTTP endpoint reads or changes it. A configuration change deploys a new version, which restarts the
Coordinator: its open sockets are dropped by that restart (clients see a non-4xxx close and, on their preflight, the
`503`), and any socket still open is ended with `service_unavailable` / `4503` the next time the Coordinator runs.

## 10. Versioning

`PROTOCOL_VERSION` is carried in every frame and on the upgrade URL. Because all objects are strict, **any** wire
change — a new event, field, enum value or changed meaning — bumps the version. The server speaks exactly one version;
SPA and Worker are deployed together, so a stale tab gets a fatal `unsupported_version` error (close `4000`) on reconnect
or on its next frame and must reload.

| Version | Change |
|---|---|
| `1` | Initial protocol. |
| `2` | The optional top-screen profile: `queue.join{profile?}`, `match.found{partner}` (§5 "Profile"). |
| `3` | POP Reactions: `chat.react`, `chat.reacted`, `chat.reaction` (§5). |
| `4` | POP Reactions: `reaction` also accepts `laugh` and `celebrate` (five kinds). |
| `5` | Matching: `profile.language` removed; `queue.join{locale?}` added as a display-language hint (§5 "Profile"). |
| `6` | Profile: `region` accepts every current ISO 3166-1 code; `subdivision` (ISO 3166-2, checked against `region`) added (§5 "Profile"). |
| `7` | Timed chat: `match.found{endsAt, serverNow}`, `chat.ended{reason: expired}` (#102). Never released. |
| `8` | Timed chat removed again (on hold, [timed-chat.md](timed-chat.md)): `match.found` without `endsAt` / `serverNow`, `chat.ended` without `expired`; the wire is that of `6` under a new number, so tabs of `7` reload. |
| `9` | Display languages: `queue.join{locale}` also accepts `es`, `fr` and `th` (I18N-03). |
| `10` | Opening hours: error code `closed` for a `queue.join` outside the daily window, with `retryAfterMs` (HOURS-01). |
| `11` | POP Passport: `queue.join{passport?: {collect?, shareCountry?}}` and the server event `passport.stamp` (PASS-02, §5 "POP Passport"). |
| `12` | Translation: `profile.allowTranslation` (`true` only), handed to the partner in `match.found{partner}` (TRANS-02, §5 "Profile"). |
