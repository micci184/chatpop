# End screen, error screen, block and report dialogs (I-16)

The end and error screens of plan §8.3, and the block / report confirmation flows used by the chat
menu and the end screen. All of them are props-only: the connection owner (I-18) builds their view
models from protocol events, and I-21 wires `chat.block` / `chat.report` and their acks.

## Structure

| Piece | File | Role |
|---|---|---|
| End screen | `src/client/pages/EndedPage.tsx` | Pink background, end reason, "search again" (primary), "home", and a report / block card for the last partner. |
| End view model | `src/client/features/ended/endedView.ts` | `EndReason` (`ChatEndedReason` + `connection_lost`), `RequeueStatus`, `SafetyActionStatus`, `requeueReadyAt`, copy. |
| Error screen | `src/client/pages/ErrorPage.tsx` | Plain explanation per `AppErrorKind`, retry (with a `RetryIntent`) and/or home. |
| Error view model | `src/client/features/errors/errorView.ts` | `AppErrorKind`, `errorKindFor({type:"protocol"\|"http"\|"connection_lost", …})`, copy. |
| Dialogs | `src/client/features/safety/{BlockDialog,ReportDialog}.tsx` | Built on `Dialog`; callbacks only, no network. |
| Dev previews | `src/client/dev/{EndedPreview,ErrorPreview}.tsx` | `/?gallery=ended&reason=…&requeue=…` and `/?gallery=error&kind=…` under `pnpm dev`; `controls=0` hides the mock panel. |

`ended` and `error` are in `ScreenName`; `App.tsx` shows placeholders for them until I-18 has the data
(end reason, error kind) to render the real pages.

## End screen

| `reason` | Title | Report / block |
|---|---|---|
| `left` | 会話を終了しました | both available |
| `partner_left` | 相手が会話を終了しました (also what a blocked user sees, protocol §5) | both available |
| `partner_disconnected` | 相手との接続が切れました | both available |
| `blocked` | 相手をブロックしました | report only (block already done) |
| `connection_lost` (client) | 接続が切れました | neither: a new connection has no last match (threat-model.md) |

- **No forced rematch.** Nothing calls `onSearchAgain` except a click.
- **Requeue cooldown.** The server enforces `LIMITS.requeueCooldownMs`. I-18 passes
  `requeue="cooldown"` until `requeueReadyAt(endedAt)` (or after a `rate_limited` answer), then `"ready"`;
  `"joining"` after sending `queue.join`. The button is `aria-disabled` with a short note, and becoming
  ready is announced. No countdown is shown.
- **Report / block.** `blockStatus` / `reportStatus` (`available | sending | done | failed | unavailable`)
  default from the reason. A finished action removes its button and moves focus to the card heading;
  progress and results are announced through a `status` region.

## Dialogs

- **Block:** explains that the partner will no longer be matched, that the block only lasts for the
  anonymous session (lost when the session expires or browser data is cleared), and that the partner is not
  told. With `chatActive` (chat menu) it also says the chat ends.
- **Report:** one required reason from `ReportReasonSchema` (radio group), an inline alert and focus on the
  first choice when none is chosen, and a "what is sent" box. That wording is a placeholder: what a report
  stores, who reads it and for how long is decided by I-21 / I-31, so no retention period is stated.

## Error screen

| Kind | From | Action |
|---|---|---|
| `session` | `session_invalid` / `session_expired`, HTTP 401 | もう一度はじめる (`verify`), home |
| `replaced` | `session_replaced` | このタブで使う (`takeover`), home |
| `outdated` | `unsupported_version` | 再読み込みする (`reload`) |
| `unavailable` | `service_unavailable` (emergency stop) | home only; never retries by itself |
| `busy` | `server_busy`, HTTP 429 | もう一度ためす (`search`), home |
| `verification` | HTTP `turnstile_failed` | もう一度ためす (`verify`), home |
| `connection` | close 1006 / 4500, network error | もう一度ためす (`search`), home |
| `unknown` | `policy_violation`, other HTTP errors | もう一度ためす (`search`), home |

The page takes only a kind, so codes, close codes, ids and exception text cannot be rendered.
