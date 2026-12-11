# chatpop protocol (v1)

This document is the contract between the SPA and the Worker / Coordinator Durable Object.
The executable form of it lives in `src/shared` and is the source of truth if the two ever disagree:

| Module | Contents |
|---|---|
| `src/shared/protocol/constants.ts` | `PROTOCOL_VERSION`, API paths, `PING_FRAME` / `PONG_FRAME`, `CloseCode` |
| `src/shared/protocol/errors.ts` | Which error codes are fatal and the close code that follows each |
| `src/shared/protocol/codec.ts` | `decodeClientEvent`, `decodeServerEvent`, `encodeEvent`, `utf8ByteLength` |
| `src/shared/schemas/*` | Zod schemas: identifiers, message text, events, HTTP bodies, enums |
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
    C->>W: GET /api/ws?v=1  Upgrade: websocket  (Origin + cookie)
    W->>W: validate Origin, version, session
    W->>D: forward upgrade with the internal sessionId
    D-->>C: 101, then session.ready (state IDLE)
    C->>D: queue.join
    D-->>C: queue.waiting {expiresAt}
```

1. **Verify.** The client runs Turnstile and gets a one-time response token.
2. **Create session.** `POST /api/session` with the token. On success the server sets the session cookie.
   If a valid session cookie already exists (`GET /api/session` returns 200), steps 1–2 may be skipped.
3. **Connect.** Open `wss://<same origin>/api/ws?v=<PROTOCOL_VERSION>`. Browsers send the cookie and `Origin` automatically.
   The Worker rejects the upgrade with an HTTP error (below) before any WebSocket exists if anything is wrong.
4. **Ready.** The DO accepts the socket and sends `session.ready`. The server state is `IDLE`.
   The client may send `queue.join` immediately after `open`; frames are processed in order.

The client state `VERIFYING` (plan §6) covers steps 1–3. Any failure there returns the client to `IDLE`.

## 2. HTTP API

All endpoints are same-origin JSON under `/api`. Error bodies are always exactly `{"error": "<HttpErrorCode>"}`
(`HttpErrorBodySchema`) and never contain internals. `Retry-After` (seconds) accompanies 429 and may accompany 503.

### `POST /api/session` — create an anonymous session

| | |
|---|---|
| Request headers | `Content-Type: application/json`; `Origin` must be in the allow list |
| Request body | `CreateSessionRequestSchema`: `{"turnstileToken": string(1..2048)}`, no other fields |
| Success | `201` `SessionInfoResponseSchema`: `{"v": 1, "sessionExpiresAt": <epoch ms>}` and `Set-Cookie` |
| Cookie | Name decided in I-06. Opaque, unguessable (≥ 128 bits of entropy), `HttpOnly; Secure; SameSite=Strict; Path=/api`, `Max-Age` = `LIMITS.sessionTtlMs`. Local dev over `http://localhost` may drop `Secure`. |

Rules:

- Only `POST` creates sessions (no state change on `GET`). The `Origin` check plus `SameSite=Strict` and the JSON
  content type together block cross-site session creation.
- The Turnstile token is sent to Siteverify exactly once, with the expected hostname/action checked (I-19).
  Failure → `403 turnstile_failed`, no cookie. Tokens are never logged or stored.
- Creating a session replaces any previous session cookie of the browser.

| Status | `error` | When |
|---|---|---|
| 400 | `invalid_request` | Body is not valid JSON or fails the schema |
| 403 | `forbidden_origin` | `Origin` missing or not allowed |
| 403 | `turnstile_failed` | Siteverify rejected the token (or it was reused) |
| 415 | `unsupported_media_type` | Not `application/json` |
| 429 | `rate_limited` | Session-creation limit hit (I-20) |
| 503 | `service_unavailable` | Emergency stop is on |

### `GET /api/session` — check the current session

`200` `{"v": 1, "sessionExpiresAt": …}` if the cookie holds a valid session, otherwise `401 session_invalid`.
Lets the client skip Turnstile while the session is still valid (plan §6: re-search needs a verified session;
an expired one must re-verify).

### `GET /api/ws?v=1` — WebSocket upgrade

| Status | `error` | When |
|---|---|---|
| 400 | `unsupported_version` | `v` query parameter missing or not `PROTOCOL_VERSION` → client must reload |
| 401 | `session_invalid` | No cookie, unknown, tampered or expired session → client re-verifies |
| 403 | `forbidden_origin` | `Origin` missing or not allowed (Cross-Site WebSocket Hijacking) |
| 426 | `upgrade_required` | Not a WebSocket upgrade request |
| 429 | `rate_limited` | Connection attempts too frequent (I-20) |
| 503 | `server_busy` | `LIMITS.maxConnections` reached |
| 503 | `service_unavailable` | Emergency stop is on |

The Worker forwards only an internal, non-secret `sessionId` to the DO (never the cookie value).

## 3. Frames

- Text frames only, each one JSON object. Binary frames are rejected (`invalid_frame`).
- Maximum frame size: `LIMITS.frameMaxBytes` (8 KiB) of UTF-8, checked by the application after receipt.
- Every frame has `v` (protocol version, currently `1`) and `type`. All objects are **strict**: unknown fields
  are rejected. Field order is irrelevant except for the heartbeat frames.
- Times are integer milliseconds since the Unix epoch (server clock). Durations are integer milliseconds.

### Identifiers

| Name | Format | Generated by | Notes |
|---|---|---|---|
| `matchId` | lowercase UUID v4 | server, per match | Not a destination. Echoed by the client only so the server can reject stale events. Never reused. |
| `clientMsgId` | `[A-Za-z0-9_-]{1,36}` | client, per `chat.send` | Correlates `chat.ack` / `error`. No authority; not forwarded to the partner. |
| session token | opaque | server | Cookie only. Never in a frame, body, URL, log or attachment. |
| `sessionId` | opaque | server | Internal. Never sent to clients. |

The partner's identity is never sent in any form.

### Message text (`text`)

Applies to `chat.send` and, defensively, to `chat.message`. The server accepts or rejects text; it never rewrites it.

- 1 to `LIMITS.messageMaxCodePoints` (500) Unicode **code points** (not UTF-16 units, not graphemes).
- Must contain at least one non-whitespace character.
- Rejected characters (`FORBIDDEN_TEXT_CHARS`):
  - C0 controls except TAB and LF — clients normalize CRLF/CR to LF before sending; DEL and C1 controls (U+007F–U+009F)
  - U+2028 LINE SEPARATOR, U+2029 PARAGRAPH SEPARATOR
  - bidi embeddings and overrides U+202A–U+202E (incl. RLO) and isolates U+2066–U+2069
  - U+FEFF (BOM / ZWNBSP), U+FFF9–U+FFFB, noncharacters U+FFFE / U+FFFF, unpaired surrogates
- Allowed on purpose: LRM / RLM / ALM (U+200E, U+200F, U+061C) and ZWJ / ZWNJ — needed for right-to-left
  scripts and emoji, and unable to reorder surrounding text by themselves.
- Clients render text as plain text only (no HTML, no Markdown, no auto-linking in MVP), each bubble isolated with
  `dir="auto"` and `unicode-bidi: plaintext` so remaining bidi characters cannot leak into surrounding UI.

Violations produce `error{code:"message_invalid", rejected:"chat.send", clientMsgId}` when the `clientMsgId` is well formed.

### Heartbeat

The client sends `PING_FRAME` (exactly `{"v":1,"type":"ping"}`) every `LIMITS.pingIntervalMs`.
The DO registers `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME))`,
so the runtime answers `{"v":1,"type":"pong"}` **without waking a hibernated object** and without counting
toward event limits. Auto-response matches byte-for-byte; a differently formatted `ping` still validates and wakes
the DO, which answers `PONG_FRAME` itself. If no pong arrives within `LIMITS.pongTimeoutMs` the client treats the
connection as lost. The server may use `ctx.getWebSocketAutoResponseTimestamp(ws)` to find dead sockets (I-12).

## 4. State machine

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> VERIFYING: start (client only)
    VERIFYING --> IDLE: verification / connect failed
    VERIFYING --> WAITING: verified, connected, queue.join
    IDLE --> WAITING: queue.join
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

Rejected events never change state. "Wrong state" → `invalid_state`; `matchId` ≠ the allowed match → `stale_match`.

| `type` | Payload (besides `v`, `type`) | Allowed in | Effect / answer |
|---|---|---|---|
| `ping` | — | any | `pong` (auto-response) |
| `queue.join` | — | `IDLE`; `ENDED` after `LIMITS.requeueCooldownMs` | → `WAITING`, `queue.waiting`. Cooldown → `rate_limited` + `retryAfterMs`. Queue full → `server_busy`. |
| `queue.cancel` | — | `WAITING` | → `IDLE`, `queue.left{cancelled}` |
| `chat.send` | `matchId`, `clientMsgId`, `text` | `MATCHED`, current match | Partner gets `chat.message`; sender gets `chat.ack`. Over `LIMITS.messageRate` → `rate_limited`. |
| `chat.typing` | `matchId`, `typing: boolean` | `MATCHED`, current match | Partner gets `chat.typing`. Sent at most every `LIMITS.typingMinIntervalMs`; excess is dropped silently. |
| `chat.leave` | `matchId` | `MATCHED`, current match | Both → `ENDED`: sender `chat.ended{left}`, partner `chat.ended{partner_left}` |
| `chat.block` | `matchId` | `MATCHED` current match, or `ENDED` with `matchId` = last match | Records the block (I-21). If the chat is active: sender `chat.ended{blocked}`, partner `chat.ended{partner_left}`. Then sender `chat.blocked`. |
| `chat.report` | `matchId`, `reason` | same as `chat.block` | Records the report (I-21). Sender `chat.reported`. Does not end the chat. Report limits → `rate_limited`. |

`reason` ∈ `spam | harassment | sexual_content | hate_speech | child_safety | dangerous_or_illegal | other`
(initial list; I-21 decides what a report stores).

### Server → client

| `type` | Payload | Sent when | Client state after |
|---|---|---|---|
| `pong` | — | answer to `ping` | unchanged |
| `session.ready` | `sessionExpiresAt` | right after accept | `IDLE` |
| `queue.waiting` | `expiresAt` | answer to `queue.join` | `WAITING` |
| `queue.left` | `reason: cancelled \| expired` | answer to `queue.cancel`, or wait reached `LIMITS.queueTimeoutMs` | `IDLE` |
| `match.found` | `matchId` | pairing done (both sides) | `MATCHED` |
| `chat.message` | `matchId`, `text`, `sentAt` | partner's message | unchanged |
| `chat.ack` | `matchId`, `clientMsgId`, `sentAt` | own message accepted and relayed (**not** a delivery or read receipt) | unchanged |
| `chat.typing` | `matchId`, `typing` | partner's typing state; `true` expires after `LIMITS.typingTtlMs` on the receiver; cleared on `chat.ended` | unchanged |
| `chat.ended` | `matchId`, `reason: left \| partner_left \| partner_disconnected \| blocked` | chat over | `ENDED` |
| `chat.blocked` | `matchId` | block recorded | unchanged |
| `chat.reported` | `matchId` | report accepted (implies nothing about outcome) | unchanged |
| `error` | `code`, `fatal`, optional `rejected`, `clientMsgId`, `retryAfterMs` | see §6 | unchanged, or `IDLE` if `fatal` |

Being blocked is reported to the blocked side as `partner_left`, so blocking cannot be detected or retaliated against.
A partner whose connection closed, errored, was replaced or expired is reported as `partner_disconnected`.

### Ordering and races

The DO processes frames one at a time per object, so each event sees a consistent state. Expected races:

- `queue.cancel` crossing `match.found`: the cancel is rejected with `invalid_state`; the client is `MATCHED`
  and may send `chat.leave`.
- `chat.send` crossing `chat.ended`: rejected with `stale_match` (with `clientMsgId`); the client marks it unsent.
- `queue.join` sent twice: the second gets `invalid_state`.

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
| `invalid_state` | no | Event not allowed in the current state |
| `stale_match` | no | `matchId` is not the current (or, for block/report, last) match |
| `rate_limited` | no | Limit hit; `retryAfterMs` says when to retry |
| `server_busy` | no | Queue or capacity full; retry after `retryAfterMs` |
| `session_expired` | **yes** → close `4401` | Session TTL passed. Re-verify (Turnstile) and reconnect. |
| `session_replaced` | **yes** → close `4009` | Another connection of the same session took over (§7) |
| `service_unavailable` | **yes** → close `4503` | Emergency stop. Show a maintenance message; do not auto-reconnect. |
| `internal_error` | no | Unexpected failure while handling one event |

`rejected` names the client event type when it was recognizable; `clientMsgId` is echoed for `chat.send`.

Repeated violations (malformed frames, rate-limit abuse) may end the connection with close code `4008`
(threshold owned by I-20). An unrecoverable server fault closes with `4500`. A normal close is `1000`.
Close reasons are short codes, never details.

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
| Waiting in queue | `queueTimeoutMs` (5 min) | `queue.left{expired}` → `IDLE` (driven by a DO alarm, I-12) |
| Session | `sessionTtlMs` (24 h) | `error{session_expired, fatal}` + close `4401`; partner gets `partner_disconnected`. HTTP calls return `401 session_invalid`. |
| Typing indicator | `typingTtlMs` | Receiver clears it locally |
| Requeue cooldown | `requeueCooldownMs` (3 s) | `queue.join` before it → `rate_limited` + `retryAfterMs` |
| Heartbeat | `pingIntervalMs` / `pongTimeoutMs` | Client treats the connection as lost |

A `matchId` dies when its chat ends. It is still accepted for `chat.block` / `chat.report` while the session is
`ENDED` with that `lastMatchId`, and never after the next `queue.join` or a reconnect.

## 9. Emergency stop

When the operator turns the emergency stop on (mechanism: I-20):

- New sessions and upgrades get `503 service_unavailable`.
- Every open socket gets `error{code:"service_unavailable", fatal:true}` and is closed with `4503`.
  Clients do not reconnect automatically.

## 10. Versioning

`PROTOCOL_VERSION` is carried in every frame and on the upgrade URL. Because all objects are strict, **any** wire
change — a new event, field, enum value or changed meaning — bumps the version. The server speaks exactly one version;
SPA and Worker are deployed together, so a stale tab gets `400 unsupported_version` on reconnect (or a fatal
`unsupported_version` error) and must reload.
