# Chat screen (I-15)

The chat screen of plan §8.3: top bar with the partner (their optional nickname, else 匿名の相手 / Anonymous, and a
line with the connection state and what they chose to share) and the end menu, the conversation, and a fixed composer. It is transport-agnostic; the WebSocket wiring is I-18, the end screen I-16 and
the block / report flows I-21.

## Structure

| Piece | File | Role |
|---|---|---|
| Screen | `src/client/pages/ChatPage.tsx` | Layout (`100dvh`, safe areas, visual viewport), composes the parts below. Props only; no network. |
| View model | `src/client/features/chat/chatState.ts` | Pure reducer over protocol events (`chat.message`, `chat.ack`, `chat.typing`, `chat.ended`, `error`) and local intents (`send`, `retry`, `disconnected`, timers). |
| Controller | `src/client/features/chat/useChatController.ts` | Owns the reducer and timers, builds client events (`chat.send`, `chat.typing`, `chat.leave`) and hands them to an injected `send(event)`. Mount one per match. |
| Draft rules | `src/client/features/chat/draft.ts` | CRLF/CR → LF, trim, then the shared `findTextProblem` (docs/protocol.md §3) with Japanese error text. |
| Parts | `ChatHeader`, `MessageList`, `Composer`, `ChatAnnouncer` | Top bar (partner, Next, ⋯ menu), conversation + scroll handling, input, screen-reader announcements. |
| Dev preview | `src/client/dev/ChatPreview.tsx` | Mock server; open `/?gallery=chat` under `pnpm dev`. Text starting with `/fail` / `/rate` / `/end` is rejected with `internal_error` / `rate_limited` / `stale_match`. |

Wiring (I-18): `src/client/features/session/ChatScreen.tsx` mounts `useChatController({ matchId, send })` with
`key={matchId}`, receives the match's chat events from the connection owner (buffered during the match-found
transition) and renders `ChatPage`. A lost connection ends the chat: the client moves to the end screen
(`connection_lost`) and discards the conversation and the composer draft ([client-state.md](client-state.md)).

## Decisions

### Keys and Japanese IME

- **Enter sends, Shift+Enter inserts a line break** on devices with a fine pointer (desktop).
- **On touch devices** (`pointer: coarse`) Enter inserts a line break and the send button sends, because the
  soft keyboard's return key is the only way to type a line break there. `enterkeyhint` follows (`send` / `enter`).
- **Ctrl/Cmd+Enter** always sends (also on touch devices with a hardware keyboard).
- **Enter never sends while an IME composition is active.** Three guards: `KeyboardEvent.isComposing`
  (Chrome, Firefox), `keyCode === 229` (Safari fires the confirming keydown *after* `compositionend` with
  `isComposing === false`), and a `compositionstart` / `compositionend` flag for anything that reports neither.
- The screen-reader hint on the textarea states the active behaviour.

### Header (UI-08)

One row at every width, in reading and Tab order: the partner on the left, then **Next** and the ⋯ menu on the right.
There is no clock or remaining time: timed chat is on hold ([timed-chat.md](timed-chat.md)).

- **Partner:** the nickname (or "匿名の相手" / "Anonymous") as the `h1`, and below it what they shared: age group,
  the flag and the place (the subdivision's name in the viewer's language once its country's names load, otherwise
  the country name; `other` shows "その他" / "Other" without a flag). Items not shared are left out; nickname and
  place truncate, so Next and ⋯ stay on screen at 320 px. The old "チャット中" status line is gone: this screen exists
  only while the chat is live, and a lost connection moves to the end screen.
- **Flag:** an `<img>` from the pinned `flag-icons` package (`src/client/features/profile/Flag.tsx`), chosen only from
  the fixed ISO 3166-1 list and served from this site (the CSP allows images from `'self'`; the build never inlines
  them, `assetsInlineLimit` in `vite.config.ts`). Its `alt` is the country name in the viewer's language. Unicode flag
  emoji are not used: Windows shows them as two letters.
- **Next:** lime pill with the `Shuffle` icon and "次の相手" / "Next", 32 px tall inside a 44 px target; accessible
  name "次の相手をさがす" / "Next: find a new partner" (starts with the visible label). One tap, no confirmation: the
  client sends `chat.leave` and goes straight to the waiting screen ([client-state.md](client-state.md) "Next").
  Disabled once "end chat" was confirmed, so one chat sends one leave.

### End menu

Leave (with a confirmation dialog), the "show partner's reactions" switch, the "translate messages" switch, block and
report.

The leave dialog (FAREWELL-01) offers three full-width choices, top to bottom: "あいさつして終了" / "Say goodbye and
leave" (primary), "あいさつせずに終了" / "Leave without a message" (secondary) and "会話を続ける" / "Keep chatting"
(ghost). Focus starts on "Keep chatting" (`Dialog` `initialFocus`), Escape keeps chatting, and the dialog names the
goodbye it would send. The goodbye is a fixed line in the sender's display language (`FAREWELL_COPY`,
`src/client/features/chat/farewell.ts`), sent as an ordinary `chat.send` right before `chat.leave` on the same
socket, so the Coordinator relays it before `chat.ended{partner_left}`; a refused goodbye never stops the leave. No
protocol change. "Next", block, report and a lost connection never show this dialog. Block and report open `BlockDialog` / `ReportDialog`
(I-16, see [end-and-error-screens.md](end-and-error-screens.md)); `ChatPage`'s `onBlock()` / `onReport(reason)`
fire only after confirmation. All menu items are plain charcoal text (no
danger color: danger text on the accent hover would be 4.39:1, below AA, see design-tokens.md).

### Topic ideas (ICEBREAK-01)

A light-bulb button ("話題のヒント" / "Topic idea") sits at the left of the composer pill **while the draft is
empty**; once the user types it disappears, so the field keeps its full width at 320 px and with the soft keyboard
open, and no idea can overwrite a draft. It opens a card that floats above the composer (nothing below moves) with
one idea, "別のヒント" / "Another one" and "使う" / "Use". "Use" puts the idea into the composer, closes the card
and focuses the field with the caret at the end; the idea goes out only when the user sends it, as an ordinary
message they can edit first. Shuffle never shows the same idea twice in a row (`nextIdeaIndex`).

- The ideas are static `Localized` copy (`src/client/features/icebreakers/ideas.ts`, 24 per language, the same
  order everywhere); the content rule is written next to the list. No network request, no history, no analytics.
- Pointer presses keep focus in the field (the soft keyboard stays as it was). From the keyboard, Enter on the
  button moves focus into the card. Escape returns focus to the field; an outside tap, Tab out or the button again
  close it. The card is a named group, mounted only while open; its idea line is a polite live region so a
  shuffled idea is read out.

### Look (Acid Green)

- The conversation starts with a one-line safety note on a grey fill.
- Own messages: lime (`brand`) bubbles on the right; partner messages: grey (`accent`) bubbles on the left; text is
  charcoal on both. Sides and screen-reader author labels, not color alone, tell them apart.
- The composer is a single rounded field with the send icon inside it, fixed at the bottom.

### Rendering and links

- Text is rendered as React text children only: no `dangerouslySetInnerHTML`, no HTML, no Markdown.
- **No auto-linking** (protocol §3, MVP). URLs stay plain text: a clickable link from an anonymous stranger
  is a phishing vector, and leaving it out removes the need for scheme filtering. If links are added later, only
  `http:` / `https:`, with `rel="noopener noreferrer"` and `target="_blank"`, and as a protocol-documented change.
- Each bubble's text is isolated with `dir="auto"` and `unicode-bidi: plaintext` (protocol §3), and wraps
  with `white-space: pre-wrap` + `overflow-wrap: anywhere`, so long words and URLs never overflow.

### Send states

| State | Shown as | Meaning |
|---|---|---|
| `sending` | 送信中… | `chat.send` went out, no answer yet |
| `sent` | 送信済み (latest sent message only) | `chat.ack`: the server **accepted and relayed** it. Never worded as delivered or read (既読 / 届きました). |
| failed `rate_limited` | 送信が続いたため送れませんでした… + 再送信 (disabled until `retryAfterMs` passes) | Over `LIMITS.messageRate` |
| failed `ended` | 会話が終了したため送信できませんでした。 (no retry) | `stale_match` |
| failed `invalid` | 送信できない内容のため送信できませんでした。 (no retry) | `message_invalid` |
| failed `error` | 送信できませんでした。 + 再送信 | Other non-fatal error (e.g. `internal_error`) |
| failed `disconnected` | 接続が切れたため送信できませんでした。 (no retry) | The connection dropped before `chat.ack`. Losing the connection ends the chat and the server never restores it (protocol §4), so a retry could only hit `stale_match` or a dead socket. |

A retry re-sends the same text under the **same** `clientMsgId` and moves the message to the end, matching the
order the partner sees. Reusing the id lets the server recognize a duplicate if the first attempt was in fact
accepted; server-side dedupe is not implemented yet (note for I-09 / I-11). Failure text uses an icon and words,
not color alone.

### Typing

- The partner indicator (three static dots in a grey pill and 「相手が入力中…」, no animation) shows on `chat.typing{typing:true}`,
  disappears on `typing:false`, on a partner message, on `chat.ended` or a lost connection, and
  `LIMITS.typingTtlMs` after the last `true`. Events for another match are ignored.
  It is not announced to screen readers.
- Own typing is reported with a leading + trailing throttle: at most one `chat.typing` per
  `LIMITS.typingMinIntervalMs`, and the final state (usually `false`) still goes out once the interval passes.
  Sending a message resets it without an extra `typing:false` (the partner's indicator clears on the message).
  Blurring the textarea reports `typing:false`; the send button cancels its `pointerdown` so pressing it keeps
  focus (and the soft keyboard) in the textarea and does not blur first. Reaching the button with Tab does blur,
  so that path sends `typing:false` before `chat.send`. After `chat.ended` or a lost connection no
  `chat.typing` goes out (a pending trailing one is cancelled).
- The server relays typing only to the current partner and drops anything faster than
  `typingMinIntervalMs − typingIntervalToleranceMs` (protocol §5, I-11).

### Validation

The composer checks the normalized draft with the shared rules on every change: over
`LIMITS.messageMaxCodePoints` code points, more than `LIMITS.messageMaxLineBreaks` line breaks, forbidden
characters (controls, bidi overrides, …) and text made only of invisible characters each produce an inline error
linked with `aria-describedby`, and disable sending. The error element is always mounted (visually hidden while
empty) so its polite live region is registered before the first error appears. A blank draft just disables sending. A code-point counter
appears from 80 % of the limit. The input is not truncated or rewritten; the user decides what to remove.

### Scrolling and announcements

- The list follows new content only while the user is within 48px of the bottom, or when the user sends.
  Otherwise the position is kept and a 「新しいメッセージ N件」 button jumps down (smooth unless Reduced Motion;
  scroll events of that programmatic smooth scroll are ignored until it reaches the bottom, `scrollend`, a wheel /
  touch, or 1 s).
- The scroll area is a labelled, focusable `section` (keyboard scrolling). It is not `role="log"`, so own
  messages and status changes are not read out.
- One polite live region announces new partner messages (「相手: …」; the latest with a count when several
  arrive together) and failed sends. History present at mount is not announced.
- Rows are memoized (`React.memo`); the reducer keeps unchanged messages by identity. At most `MAX_HISTORY`
  (500) messages are kept per chat; older ones drop off the top, which also bounds the announcer's per-update scan.

### Mobile

The screen is a fixed `100dvh` box. `index.html` sets `interactive-widget=resizes-content`, so Chrome for Android
resizes the layout viewport (and `dvh`) for the soft keyboard. iOS Safari shrinks and scrolls only the visual
viewport; while it is smaller than the window or scrolled, the screen takes its `height` and follows its `offsetTop`,
so the composer stays above the keyboard. Pinch-zoom (`visualViewport.scale ≠ 1`) is ignored. Neither path has been
verified on a real device yet. Header and composer pad with `env(safe-area-inset-*)`. On wide screens the
column is centered at `--content-max` (560px).
Nothing may overflow the fixed box: browsers scroll even an `overflow: hidden` box to reveal the caret, which
would push the header off screen while typing. The message scroller is therefore `relative`, so the bubbles'
visually hidden author labels stay inside it (I-17, see [accessibility.md](accessibility.md)).
