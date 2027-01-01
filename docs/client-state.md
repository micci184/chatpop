# Client state machine and connection (I-18)

How the SPA drives the flow of plan §6 over the WebSocket of [protocol.md](protocol.md). The server is the source of
truth for matching; the client only shows what server events, connection ends and the user's own intents say.

## Structure

| Piece | File | Role |
|---|---|---|
| Connection | `src/client/features/session/connection.ts` | One socket to `websocketUrl(location)` (`/api/ws?v=<PROTOCOL_VERSION>`, the only place the URL is built). Decodes every frame with the shared schemas, heartbeats with `PING_FRAME`, ends on a fatal error, close code, missed pong, `offline` event or undecodable frame. Never reconnects. |
| Preflight | `src/client/features/session/checkSession.ts` | `GET /api/session` before a reconnect: `valid` / `invalid` / `unavailable` / `failed`. |
| State machine | `src/client/features/session/flow.ts` | Pure `flowReducer`: one `FlowState` per screen (`landing`, `waiting`, `chat`, `ended`, `error`). Reuses `matchingReducer` (I-14) for the waiting screen. |
| Owner | `src/client/features/session/useChatFlow.ts` | Holds the connection and the state, routes events, turns intents into client events, runs the cooldown / retry timers. |
| Chat wiring | `src/client/features/session/ChatScreen.tsx` | `useChatController` (I-15) + `ChatPage`, keyed by `matchId`. Routes `chat.reacted` / `chat.reaction` / errors for `chat.react` to the reactions, `chat.ended` to both. |
| POP Reactions | `src/client/features/reactions/` | One store per match (`store.ts`, `useReactions`), outside React state so a reaction re-renders only `ReactionBar` and `ReactionOverlay`, never the message list. Draws an own reaction only on `chat.reacted`, a partner's once per `reactionId` (bounded id set per match), at most `LIMITS.reactionMaxConcurrent` at once (extra dropped, never queued). The buttons wait `reactionMinIntervalMs` and the `reactionRate` window by the local clock, and `retryAfterMs` after `rate_limited`; nothing is re-sent, stored or logged, and `chat.ended` / unmount clears every node and timer. The chat menu's "show partner's reactions" switch (#84) hides received ones (not drawn, not announced, those on screen removed); the choice lives in `preference.ts` (module memory) so it carries to the next match of the tab and resets on reload or a new tab: never in `localStorage`. `ChatAnnouncer` speaks received reactions through the polite live region, at most one per `REACTION_ANNOUNCE_GAP_MS` (3 s, latest kind only) and not within 3 s after a message announcement; own reactions are not announced. |
| Shell | `src/client/App.tsx` | Renders the page for the current `FlowState`; pages stay props-only. |

## States

```mermaid
stateDiagram-v2
    [*] --> landing
    landing --> waiting: human check + session created → connect, queue.join
    waiting --> waiting: queue.left / errors (waiting page states), retry
    waiting --> chat: match.found → transition played
    waiting --> ended: chat.ended during the transition
    chat --> ended: chat.ended, or connection lost (connection_lost)
    chat --> waiting: Next (chat.leave, then queue.join after the requeue cooldown)
    chat --> error: fatal error
    ended --> waiting: search again (queue.join on the open socket, or preflight + new socket)
    ended --> error: fatal error
    waiting --> landing: home / verify again
    ended --> landing: home
    error --> waiting: retry (search / takeover)
    error --> landing: home / verify again
```

- **Landing = IDLE / VERIFYING.** Turnstile and `POST /api/session` run inside the landing page (I-19). After
  `onStart` the client connects at once (a fresh session needs no preflight) and sends `queue.join` on `open`.
- **Waiting.** Errors while waiting (fatal or not, including a lost connection) stay on the waiting screen, which
  has its own error states and retry actions (I-14).
- **Chat.** Chat events that arrive during the short match-found transition are buffered and delivered when the
  chat screen subscribes, so nothing is lost before it mounts.
- **Ended.** `requeue` is `cooldown` until `LIMITS.requeueCooldownMs` after the end (or a `rate_limited`
  answer's `retryAfterMs`), then `ready`; `joining` while `queue.join` is in flight. `queue.waiting` moves to the
  waiting screen; `queue_full`, `closed` (outside the opening hours, HOURS-01: no retry is offered) and other
  rejections are shown there too.
- **Error.** Only fatal errors during a chat or on the end screen. `retryAvailable` stays false until `retryAfterMs`
  has passed.

## Decisions

### Reconnecting

- **Nothing reconnects by itself** (protocol §6 allows one automatic retry; chatpop uses none). Every reconnect is a
  click: "search again" or "retry".
- **A reconnect always starts with the preflight** `GET /api/session`: `valid` → new socket + `queue.join`;
  `invalid` → the waiting screen's "start again" (verify) state; `unavailable` → maintenance (no retry);
  `failed` → "connection lost".
- **`session_replaced`** shows "open in another tab". "Use this tab" reconnects; the newest connection wins
  (protocol §7). No automatic takeover, so two tabs never ping-pong.
- **Waits the server asked for are honoured.** After `queue.left` / `chat.ended` (requeue cooldown) and after any
  `retryAfterMs` (`rate_limited`, `queue_full`, `server_busy`), a "search again" shows the waiting screen and sends
  `queue.join` (or opens the socket) only once the wait is over. Cancelling meanwhile drops the attempt.
- **Losing the connection ends the chat.** A chat is shown as ended (`connection_lost`) and never as restored: the
  conversation is gone with the chat screen, and the next connection starts in IDLE with an empty chat.
  Block / report of that partner are then unavailable (a new connection has no last match).

### One Turnstile retry path: the landing page

Every Turnstile or session-creation problem (`turnstile_failed`, widget expiry / timeout / error, `rate_limited`,
`service_unavailable`, network) is retried **inside the landing page's human check**, which renders a fresh widget
(I-19). The error screen's `verification` kind was removed, so there is no second path. A fatal
`session_invalid` / `session_expired` and an `invalid` preflight show "start again", whose `verify` intent closes
the connection and returns to the landing page.

### Drafts and dialogs when a chat ends

The chat ends from the server's side at any moment (the partner leaves or disconnects, the session expires). What
the user was typing is **discarded on purpose**:

- **Composer draft:** dropped with the chat screen. It was addressed to a partner who is gone; keeping it would risk
  sending it to the next, different partner. Nothing is persisted, and the next chat starts with an empty composer.
- **Leave / block / report dialogs:** closed with the chat screen, and a reason chosen in the report form is
  dropped. The end screen focuses its heading (the end reason is read first) and still offers report and block for
  the same match; a report or block already sent carries its progress over, so the match is not reported twice.

### Next (UI-08)

"Next" in the chat header ends the chat and searches again in one tap, without a confirmation or the end screen:

1. `chat.leave` for the current match goes out on the open socket; the partner gets the usual `chat.ended{partner_left}`
   and end screen. The chat's late events are dropped, and the composer draft and dialogs go with the chat screen
   (as above).
2. The waiting screen shows at once and focuses its heading. Its `chat.ended{left}`, arriving there, changes nothing
   on screen.
3. `queue.join` (with the same profile and display language) goes out when `LIMITS.requeueCooldownMs` has passed,
   counted from the later of the tap and the server's `chat.ended`, so the server's cooldown is never hit. No
   countdown is shown. A rejection or a lost connection is shown by the waiting screen as for any search.

Next skips the end screen, which is where a partner can be reported or blocked after a chat: both stay in the ⋯ menu
during the chat, and nothing is offered for that partner after Next (operator decision, #113). The server prefers
someone other than the previous partner for the next match (architecture.md "Matching").

### Online count on the landing page (PRESENCE-02)

`useOnlineCount` (`src/client/features/presence`) fetches `GET /api/online` when the landing page mounts and every
60 s while the document is visible; a hidden tab stops the interval, and becoming visible fetches at once and
restarts it. `fetchOnline` returns a number only for a `200` whose body matches `OnlineResponseSchema` and whose `at`
is at most 2 minutes old; anything else (network error, 10 s timeout, other status, invalid body, stale value) is
`null`, and `null` empties the line: a failed refresh hides an earlier number rather than keeping it. Only the
validated number reaches the DOM, formatted with `Intl.NumberFormat` for the display language. The request carries no
credentials and the count never gates the start button.

### Cancel crossing `match.found`

If `match.found` arrives after the user pressed cancel (protocol §5), the user's wish wins: the client sends
`chat.leave` for that match at once and shows "stopped searching" instead of opening the chat.

### Block and report

The client sends `chat.block` / `chat.report` for the current match (chat) or the last match (end screen, while the
connection lives) and tracks their progress (`sending` → `done` on `chat.blocked` / `chat.reported`, `failed` on a
rejection, e.g. `rate_limited` for the report limit). What the server records and for how long is in
architecture.md "Blocks and reports"; the report dialog states the same (`REPORT_COPY.disclosure`).

## Privacy

These are kept in the browser. The display language: one `localStorage` key (`chatpop.locale`), written only
when the user switches by hand and read back only if it is one of `LOCALES`. A language detected from the browser
is not stored. Switching re-renders the copy in place; it keeps the typed profile and opens no connection.

The POP Passport collection (PASS-02, PASS-03): one `localStorage` key (`chatpop.passport`, format 2,
`src/client/features/passport/store.ts`) with the two settings (`collect`, `shareCountry`, both off by default), one
signed stamp per collected country, the countries not yet shown as new, the Passport nickname and the backup status
(on, what is still to upload, `lost`). It holds no partner, match, session, Passport id or credential: the sync token
is an HttpOnly cookie, and the recovery phrase is returned to the UI once and never stored. Corrupt data is dropped;
format 1 is read with no nickname and the backup off. The settings are sent with each `queue.join` only when one is
on; a received `passport.stamp` is stored once per country (`addStamp`), and `usePassport` re-renders the UI on every
change.

The translation switches (TRANS-02): one `localStorage` key (`chatpop.translation`,
`src/client/features/translation/settings.ts`) with `allow` and `receive`, both off by default. `allow` is sent as
`profile.allowTranslation: true` with the next `queue.join`; `receive` stays on the device. Translations themselves
live only in the chat page's memory, beside the messages by key, and are dropped with it (translation-plan.md §14).

Parting words (FAREWELL-01): the end screen after `partner_left` shows the partner's last message only when it is one
of the canned goodbyes of `FAREWELL_COPY` (any display language) and arrived within `PARTING_WORDS_WINDOW_MS` (5 s)
before the end. `useChatFlow` keeps that one fixed text in memory until the next match; typed messages are never
kept past the chat, as before.

The color theme (THEME-01): one `localStorage` key (`chatpop.theme`, `src/client/features/theme/preference.ts`),
`{ v: 1, theme }` with one of `THEME.themes` or `device`; Acid Green when nothing (or anything unreadable) is stored.
`/assets/theme-init.js` reads it before the first paint and sets `data-theme` on `<html>`; the app then follows a new
choice, another tab and the device's light / dark switch. Nothing is sent.

The match alerts (NOTIFY-01): one `localStorage` key (`chatpop.matchAlerts`, `src/client/features/notify/settings.ts`)
with two switches, `sound` and `notify`, both off by default. Nothing else is kept and nothing is sent: on
`match.found` the flow hands the match id to `matchAlerts()` (`alerts.ts`), which remembers the last 16 ids so a match
alerts once, plays a short Web Audio tone when `sound` is on (the audio is prepared in the Start click, the gesture
browsers require), and shows a notification only when `notify` is on, the permission is granted and the page is hidden.
The notification holds the brand name and a fixed line in the display language, never anything about the partner; it
closes when the page becomes visible and a click focuses the tab. Phones get no notification switch: they cannot show
one from a page without a Service Worker, and chatpop has none (PWA-01). The permission is asked only from a click
on the switch.

The backup (`src/client/features/passport/backup.ts`) uploads queued changes after a new stamp and on app start
(`syncPassport`, one request at a time), and reads the backup when the Passport screen opens (`pullPassport`); never
on a timer. A failed request leaves the queue in storage for the next try. `passport_signed_out` turns the backup off
on this device and sets `lost`; the device keeps its collection and never turns a backup on again by itself, so a
deleted backup is not brought back.

The Passport screens (PASS-04): `/passport` marks the countries it shows as new as seen (`markStampsSeen`), and
"Reset this device" removes the key (`resetPassport`), after disconnecting the device from its backup when one is on.

The top page's profile form while the visitor looks at POP Passport: one `sessionStorage` key
(`chatpop.landingDraft`, `src/client/features/landing/draft.ts`), written only when the Passport link is followed
and removed as soon as the top page reads it back. It holds what was typed (nickname, age group, country,
subdivision), never sent anywhere, and is gone when the tab closes.

The install hint: one `localStorage` key (`chatpop.installHint`, `src/client/features/install/installPrompt.ts`)
holding only `dismissed`, written when the hint is closed and sent nowhere.

Every key above is listed in `BROWSER_STORAGE` (`src/client/lib/browserStorage.ts`) with the privacy draft's item
that describes it; `tests/unit/client/browser-storage.test.ts` fails on a key used without an entry or an entry whose item
is missing from the draft (CLEAN-11).

The `localStorage` settings above except the display language (match alerts, translation, theme, install hint, POP
Passport) share one store, `createDeviceSetting` (`src/client/lib/deviceSetting.ts`, CLEAN-05): read once per page
and then kept in memory, with corrupt or unknown data read as the setting's default and storage that cannot be used
keeping the value for the page only. A change made in another tab (the `storage` event) replaces the value and
re-renders, for every one of them. Each module exports its hook next to its store (`useMatchAlertSettings`,
`useTranslationSettings`, `useThemeChoice`, `useResolvedTheme`, `usePassport`).

Message bodies live only in the chat screen's controller state and are discarded with it; they, the session cookie
and tokens are never logged or persisted, and frames are never logged. Chat text is rendered as plain text (I-15).
