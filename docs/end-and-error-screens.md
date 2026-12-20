# End screen, error screen, block and report dialogs (I-16)

The end and error screens of plan §8.3, and the block / report confirmation flows used by the chat
menu and the end screen. All of them are props-only: the connection owner (I-18) builds their view
models from protocol events, and I-21 wires `chat.block` / `chat.report` and their acks.

## Look (Acid Green, docs/design-guidelines.md)

Both screens put the message in the middle (status mark, heading, one line of body text) and the actions at the bottom,
so the buttons stay in thumb reach and nothing jumps when a hint line appears (the hint line always takes its space).
The status mark is decorative (`aria-hidden`); the heading says what happened.

## Structure

| Piece | File | Role |
|---|---|---|
| End screen | `src/client/pages/EndedPage.tsx` | Off-white page, the status mark (charcoal bubble with the logo's lime burst), the end reason, then at the bottom "search again" (primary), "home", and two quiet report / block buttons for the last partner (no card). |
| End view model | `src/client/features/ended/endedView.ts` | `EndReason` (`ChatEndedReason` + `connection_lost`), `RequeueStatus`, `SafetyActionStatus`, `requeueReadyAt`, copy. |
| Error screen | `src/client/pages/ErrorPage.tsx` | Same layout as the end screen with the `alert` status mark ("!"): plain explanation per `AppErrorKind`, then retry (with a `RetryIntent`) and/or home at the bottom. |
| Error view model | `src/client/features/errors/errorView.ts` | `AppErrorKind`, `errorKindFor({type:"protocol"\|"http"\|"connection_lost", …})`, copy. |
| Dialogs | `src/client/features/safety/{BlockDialog,ReportDialog}.tsx` | Built on `Dialog`; callbacks only, no network. |
| Dev previews | `src/client/dev/{EndedPreview,ErrorPreview}.tsx` | `/?gallery=ended&reason=…&requeue=…` and `/?gallery=error&kind=…` under `pnpm dev`; `controls=0` hides the mock panel. |

`App.tsx` renders both from the client state machine (I-18, [client-state.md](client-state.md)).

## End screen

| `reason` | Title | Report / block |
|---|---|---|
| `left` | 会話を終了しました | both available |
| `partner_left` | 相手が会話を終了しました (also what a blocked user sees, protocol §5) | both available |
| `partner_disconnected` | 相手との接続が切れました | both available |
| `blocked` | 相手をブロックしました | report only (block already done) |
| `connection_lost` (client) | 接続が切れました | neither: a new connection has no last match (threat-model.md) |

- **Parting words (FAREWELL-01).** With `partner_left`, a canned goodbye that was the partner's last message (within
  5 s) is shown under the body as a labelled figure (`partingWords`, client-state.md "Privacy"). Typed text never is.
- **No forced rematch.** Nothing calls `onSearchAgain` except a click.
- **Requeue cooldown.** The server enforces `LIMITS.requeueCooldownMs`. I-18 passes
  `requeue="cooldown"` until `requeueReadyAt(endedAt)` (or after a `rate_limited` answer), then `"ready"`;
  `"joining"` after sending `queue.join`. The button is `aria-disabled` with a short note, and becoming
  ready is announced. No countdown is shown.
- **Report / block.** `blockStatus` / `reportStatus` (`available | sending | done | failed | unavailable`)
  default from the reason. A finished action removes its button and moves focus to the (visually hidden) section heading;
  progress and results are announced through a `status` region.

## Dialogs

- **Block** (plan §7.2): the partner becomes *less likely* to be matched again during the current anonymous
  session — not "never". The block ends when the blocker's session expires or browser data is cleared, and the
  partner can get around it by starting a new session or clearing browser data, so the dialog says it is not full
  protection. With `chatActive` (chat menu) it adds that the chat ends and the partner only sees "相手が会話を終了しました"
  (protocol §5); from the end screen it only says the partner is not told (they receive nothing).
- **Report:** one required reason from `ReportReasonSchema` (radio group), an inline alert and focus on the
  first choice when none is chosen, and a "通報について" box: the reason and which conversation are sent; what the
  operator stores and for how long is still being decided (I-21 / I-31) and will be in the privacy policy. It does
  not claim that only that is kept, states no retention period and makes no claim about a report's authenticity.

### Progress contract (I-18 / I-21)

`SafetyActionStatus` (`src/client/features/safety/status.ts`): `available | sending | done | failed | unavailable`.

| Screen | Props | Behaviour |
|---|---|---|
| `ChatPage` (current match) | `reportStatus?`, `blockStatus?` (default `available`) | The menu entry is `aria-disabled` while `sending` and after `done` (labels 送信中… / 通報済み / ブロック中…), so one match is reported at most once; `failed` allows another try. A one-line notice under the header shows and announces progress (`role="status"`). |
| `EndedPage` (last match) | `reportStatus?`, `blockStatus?` (default from the reason) | The report / block button is disabled while `sending` and removed after `done`; the result is shown and announced. |

I-21 sets `sending` when it sends `chat.report` / `chat.block`, `done` on `chat.reported` / `chat.blocked`, `failed`
on an `error` that rejected it. A block during a chat also ends it (`chat.ended{blocked}`), so I-18 moves to the end
screen with `reason="blocked"` (block `done`, report still available). Carry `reportStatus` over from the chat to the
end screen for the same match so it is not reported twice.

If the chat ends while the block or report dialog is open, the switch to the end screen unmounts the dialog and drops
what the user had chosen, on purpose (I-18, [client-state.md](client-state.md#drafts-and-dialogs-when-a-chat-ends)).
The end screen still offers both actions for the last match.

## Error screen

| Kind | From | Action |
|---|---|---|
| `session` | `session_invalid` / `session_expired`, HTTP 401 | もう一度はじめる (`verify`), home |
| `replaced` | `session_replaced` | このタブで使う (`takeover`), home |
| `outdated` | `unsupported_version` | 再読み込みする (`reload`) |
| `unavailable` | `service_unavailable` (emergency stop) | home only; never retries by itself |
| `busy` | `server_busy` (with `retryAfterMs`) | もう一度ためす (`search`), home |
| `too_many_starts` | HTTP 429 `rate_limited` (only `POST /api/session`) | もう一度ためす (`verify`), home |
| `connection` | close 1006 / 4500, network error | もう一度ためす (`search`), home |
| `unknown` | `policy_violation`, other HTTP errors | もう一度ためす (`search`), home |

The page takes only a kind, so codes, close codes, ids and exception text cannot be rendered.

**Waiting before a retry.** `server_busy` carries `retryAfterMs` (protocol §6: wait, then let the user retry), and a
429 may carry `Retry-After`. I-18 passes `retryAvailable={false}` until `retryReadyAt(receivedAt, retryAfterMs)` and
then `true`; the button is `aria-disabled` with a short note meanwhile, becoming usable is announced, and no
countdown is shown. The page has no timer of its own and never retries by itself.

**Turnstile failures.** There is one retry path: the landing page's human check (PR #47, I-19), which renders a
fresh widget. This screen has no `verification` kind, and `errorKindFor` does not accept `turnstile_failed`
(I-18, [client-state.md](client-state.md#one-turnstile-retry-path-the-landing-page)).
