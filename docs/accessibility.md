# Responsive layout and accessibility (I-17)

Target: WCAG 2.2 AA on every screen of the chat flow, at any width from 320px, with keyboard, touch and
screen readers (plan §8.2–§8.4). This page records what is checked, how, and what is still open.
Re-run the checks below whenever a screen changes.

## Automated checks (CI)

| Check | Where | What it covers |
|---|---|---|
| axe-core 4.14 | `tests/unit/client/a11y.test.tsx` (helper `axe.ts`) | WCAG 2.0–2.2 A/AA + best-practice rules on the whole document for every screen and state: landing (incl. the human check running / failed / unavailable), terms, privacy, contact, the App placeholder, waiting (all states and error kinds), chat (empty, messages with every send state, typing, safety progress), end (every reason, cooldown, joining, safety progress), error (every kind, retry waiting), the chat menu and every dialog (leave, block, report incl. its validation error). Serious and critical violations fail; minor / moderate ones fail too unless a test allows a rule with a reason (none is allowed today). |
| Keyboard | same file, `keyboard operation` | Tab order and activation on every screen: landing (display language → nickname → age group → country / region (and its clear button when set) → subdivision (disabled until a country with subdivisions is chosen) → start → footer links; the two location fields are comboboxes, UI-09), legal, waiting, chat (Next → menu → conversation → retry → composer → send; the remaining time joins between Next and menu with #103; Escape closes the menu; tabbing out closes it; after Next, focus moves to the waiting screen's heading), leave dialog (Escape cancels, focus returns to the menu button), end (actions → report → block; report dialog by keyboard), error. |
| Focus on screen change | same file, `focus on screen change` | `useScreenFocus` moves focus to each flow screen's `<h1>` (landing → waiting → chat → end → error → landing), and the App shell does so after the landing CTA. Initial page load keeps the browser's focus. |
| Structure | same file | Exactly one `<h1>` and one `<main>` per screen, a `<title>` per screen, a small fixed set of live regions per screen and no `aria-live="assertive"`; re-rendering a screen with new props does not move focus; every link and button has `tap-target`. |
| Contrast | `tests/unit/client/contrast.test.ts` | Every text / non-text token pair the screens use, computed from `public/assets/theme.css`, meets 4.5:1 / 3:1, and the ratios in [design-tokens.md](design-tokens.md) match the tokens. |
| Real browser | `tests/e2e/a11y.spec.ts` (Playwright, Chromium, CI E2E job) | axe 4.14 with the WCAG 2.0–2.2 A/AA tags **including `color-contrast`** on landing (ja and en), terms, privacy, contact and error screens at 320 / 390 / 768 / 1440px; waiting, chat (with a long message), the chat menu, the report dialog and the end screen in a real two-user flow. No horizontal scroll at those widths and at 200% text (1280px); a visible focus outline (≥ 2px) on every Tab stop of the landing and end screens; no animation longer than 10 ms on the waiting screen under reduced motion. Added in #74. |
| Document shell | `tests/unit/client/index-html.test.ts` | `<html lang="ja">`; the viewport meta keeps `viewport-fit=cover` and `interactive-widget=resizes-content` and does not block zoom. |

happy-dom has no layout. axe therefore reports `color-contrast` as "incomplete" there (the only rule allowed to be
incomplete: any other incomplete rule fails the test, so a rule cannot silently drop out after an upgrade), and
`target-size` (WCAG 2.5.8) always passes because every box is 0 × 0. `:focus-visible`, tap sizes and the 320px
no-horizontal-scroll rule are therefore covered by the browser check below; a static test only guards that every
link and button carries the `tap-target` utility.

## Browser check (manual, `pnpm dev`)

Run on 2026-12-11 in the Claude desktop app's browser pane (Chromium) against `pnpm dev`, every screen at
320 / 375 / 390 / 768 / 1440px: the screens and previews `/`, `/terms`, `/privacy`, `/contact`, `/?gallery=waiting`
(`state=` waiting, cancelled, expired, matched, error), `/?gallery=chat`, `/?gallery=ended` (`reason=` partner_left,
left + `requeue=cooldown`, blocked, connection_lost) and `/?gallery=error` (`kind=` connection, unavailable, busy + `wait`).
On each: axe 4.14 with the same tags **including `color-contrast`** (dev mock panel excluded), horizontal overflow
(`scrollWidth` vs. viewport) and the size of every visible link / button / field (≥ 44 × 44px, or its label).
Result: no violations, no incomplete contrast results, no horizontal scroll, no target under 44px.
The chat menu and the leave / block / report dialogs (report with its validation error) were also checked with axe
in the browser: no violations, and closing a dialog returns focus to the menu button.

Soft keyboard: the browser pane cannot open a real one, so the chat screen was checked at 375 × 400px, which is what
`interactive-widget=resizes-content` produces on Android while the keyboard is up, with the composer focused and
typing. This found a bug, fixed here: the bubbles' visually hidden author labels were positioned outside the message
scroller, so the screen box overflowed and the browser scrolled it to reveal the caret, pushing the header off screen.
The scroller is now the labels' containing block (`relative`), and nothing overflows the screen box.

Screenshots are linked from the PR (not committed).

## UI renewal check (#74, 2026-12-13)

The Acid Green screens were checked again after the renewal (#70–#73, #80):

- `tests/e2e/a11y.spec.ts` (above) passes. Before the fix it found the only automated failure: on `/privacy` at
  320px a long URL did not wrap and the page scrolled sideways by 6px. Legal texts now use `overflow-wrap:anywhere`.
- Screenshots of every screen at 320 / 390 / 768 / 1440px were compared with `docs/ui-reference.png` (linked from
  the PR, not committed). Fixed: headings that broke one or two characters onto a new line at 320px (dialog titles
  and the legal page title now use `text-balance` with phrase-aware breaking; the legal title is smaller below the
  `sm` breakpoint).
- Display-language switch: a disclosure button (`aria-expanded`) whose name starts with the visible language name,
  then the purpose in parentheses ("日本語 (表示言語)"), with a 44 px tap target around a compact 32 px pill. It opens a
  list of buttons below it, inside the viewport (the native select it replaced opened upwards off screen on macOS
  with a late entry chosen). Each entry carries its own `lang`, is 44 px tall, and the current one has a check, bold
  text and `aria-current`. Focus moves to the current entry on open; ↑ / ↓ (wrapping), Home and End move; Escape
  closes and returns focus to the button; Tab out or a click outside closes it
  (`has-[select:focus-visible]`). The decorative `Languages` icon was removed.
- Online count (PRESENCE-02): plain text in a small pill under the tagline (number in `text` bold, the rest in
  `muted`, both on `surface`); the Brand dot is decorative (`aria-hidden`), so the meaning never depends on color. It is not a live
  region: the 60 s refreshes are not announced. Its height is reserved, so the page does not shift when it appears,
  and it has no fade (a half-transparent line would drop below the contrast minimum). Checked by axe at every width
  with the count shown (E2E).
- Kept on purpose, unlike the reference: no phone frame or status bar, timer or feature-icon row
  (unapproved or marketing-only), no reaction buttons yet (POP Reactions, #82–#85), and a darker input border
  (`border` token) because the reference's light border is under 3:1 non-text contrast.

Not verified in this pass (no claim is made for them): VoiceOver / TalkBack / NVDA, iOS Safari and Android Chrome on
real devices, 200% text on every screen other than landing and chat, Windows forced colors. See Known limits.

## POP Reactions check (#84, 2026-12-13)

- Five real buttons with localized names ("Goodを送る" / "Send Good"), visible focus, tooltips on keyboard focus
  as well as hover, 44px targets at 320px; the throttled state is `aria-disabled` plus a visible reason, not color.
- The floating reactions are `aria-hidden`. Received ones are announced through the chat's polite live region
  ("相手のリアクション: Good"), at most one per 3 s (latest only) and never within 3 s after a message announcement;
  own reactions are not announced.
- The chat menu has a "相手のリアクション" switch (`role="switch"`, state written as オン / オフ). Off stops both
  the animations and the announcements of received reactions; sending still works. Not stored (tab only).
- Reduced Motion: a short fade in place, no rising, scaling or rotation (component tests and the CSS override).
- axe passes with reactions on screen, while throttled and with the menu open (component tests).

Not verified: VoiceOver / TalkBack / NVDA in a real browser, iOS Safari and Android Chrome devices.

## Country / region search check (#117, UI-09, 2026-12-13)

- The country / region and subdivision fields are editable comboboxes with list autocomplete (WAI-ARIA APG):
  `role="combobox"` on the text field with `aria-expanded`, `aria-autocomplete="list"` and, while the list is open,
  `aria-controls` and `aria-activedescendant`; `role="listbox"` / `role="option"` with `aria-selected` on the
  active option. The listbox exists only while open and not empty; with no match a plain "候補はありません" note
  is shown and the field is collapsed.
- Keyboard: ↓ / ↑ open the list and move, Alt+↓ opens it without moving, Enter chooses the active option (or the
  first match after typing), Escape closes the list and a second Escape clears the field, Tab moves on without
  choosing. Focus stays in the text field; Home / End stay the text field's. Typed text that was not chosen is
  dropped on blur (no free text). An IME's Enter never chooses (`isComposing`, `keyCode` 229, composition
  events); the list filters while composing.
- The number of matches is announced politely about 0.7 s after typing settles ("12件の候補" / "Results: 12",
  "候補はありません" when none), never per keystroke; the chosen name is announced on selection. One polite region
  per field.
- An option is named by the country in the display language only: the flag is `alt=""` and the other-language
  name or alias that matched is an `aria-hidden` hint with its own `lang`. A visible clear button ("選択を解除" /
  "Clear") returns the field to unset; clearing the country clears the subdivision.
- Tab order on the landing page: display language → nickname → age group → country / region (→ its clear button
  when set) → subdivision (→ its clear button) → start → footer links.
- Checked: component tests (ARIA states, keyboard paths, IME guard, announcements, axe with the list closed, open
  and empty), Playwright in Chromium and WebKit (keyboard only, axe with the list open / filtered / empty at
  320 / 390 / 768 / 1440 px, the open list inside the viewport with 44 px rows at 320–1440 px).

Not verified: VoiceOver / TalkBack / NVDA, real devices with a soft keyboard (the list's height follows
`visualViewport`, only approximated by short viewports), Chinese and Korean IMEs in a real browser.

## Extended chat experience check (QA-01, #106, 2026-12-13)

Everything added by the Chat Experience Expansion milestone, checked together:

- Automated: axe (component tests, every screen and state) and in Chromium and WebKit (`tests/e2e/a11y.spec.ts`,
  including color contrast) on the landing page in all five display languages at 320 / 390 / 768 / 1440 px, with the
  country list open, filtered and empty; waiting, chat (header with flag, place and Next), menu, dialogs and end
  screens; no horizontal scroll at those widths and at 200% text; a visible focus ring on every Tab stop of landing and
  end screens; Reduced Motion on the waiting screen and for reactions.
- Keyboard only: landing (language, profile, comboboxes, start), Next from the chat header, report / block from the
  chat menu and from the end screen, the reaction bar (focus stays in the composer).
- Screenshots of landing and chat at 320 / 375 / 390 / 768 / 1440 px in ja, en, ko, zh-Hans and zh-Hant (PR #106).

Not verified, and not counted as done: VoiceOver (iOS / macOS), TalkBack and NVDA; real iOS Safari and Android Chrome
devices with a soft keyboard; Chinese and Korean IMEs in a real browser; Windows forced colors. WCAG 2.2 AA remains the
target; conformance is not claimed.

## POP Passport check (PASS-04, #143, 2026-12-15)

- Automated: axe in the component tests (both pages, empty and collected, every state of the backup section, the
  dialogs) and in Chromium and WebKit (`tests/e2e/a11y.spec.ts`, including color contrast) on `/passport` (with the
  not-collected list open), the share dialog, `/passport/settings` and its restore and reset dialogs, in all eight
  display languages at 320 and 1280 px, with no horizontal scroll; a visible focus ring on every Tab stop; the
  switches toggle with Space; closing the share dialog returns focus to the Share button.
- Names, roles and states: the switches are `role="switch"` with `aria-checked`, their state also written as text
  ("On" / "Off"), the connection-country explanation tied with `aria-describedby`; collected and not-collected
  countries are told apart by headings, a check mark or dashed circle and the list they are in, never by color or
  flag alone (flags beside a name are decorative); the "NEW" badge has screen-reader text; the backup state is a
  word plus an icon shape; the share preview is `role="img"` with a text description of what the image holds.
- Live regions: the settings page announces results and errors (`status` / `alert`); the chat's new-stamp notice is
  a polite `status` region, announced once, never focused, not a link, and ignores the pointer.
- Reduced motion: nothing in Passport moves except the switch knob and the chevron, whose transitions use the
  motion tokens (0 ms with reduced motion); the chat notice appears and leaves without animation.
- Screenshots at 320 / 375 / 390 / 768 / 1440 px in the PR.

Not verified, and not counted as done: VoiceOver, TalkBack and NVDA; the Web Share sheet on real iOS and Android
devices (Chromium on a desktop takes the fallback); copying with the clipboard on iOS Safari.

Re-run for the POP Passport validation (PASS-05, #144, 2026-12-15): the same automated checks in Chromium and WebKit
(`pnpm test:e2e`, `pnpm test:e2e:webkit`) and the component axe tests, with no change needed; the screen-reader
pass is still open and stays listed above.

Restyle (PASS-06, #156, 2026-12-15): the same automated checks after the new layout. The back and settings icon links
are named with `aria-label`; the country tiles keep the name as text (flags stay decorative); the locked tile is a
button whose name starts with its visible text ("N to go") and adds the not-collected count, with `aria-expanded`
and `aria-controls` for the list it opens; the backup switch keeps its state in text and its explanation tied with
`aria-describedby`; the Passport entry on the top page is one link read as name, tagline and count, and comes right
after the start button in the Tab order.

## Share chatpop (SHARE-01, #164, 2026-12-20)

- Automated: axe in the component tests on the open sheet; the E2E opens it from the top page, checks it sits
  below the start button, closes it with Escape and checks focus returns to the "Share" row.
- The sheet is the shared `Dialog` (native modal: focus trap, Escape, focus returned). "Post on X" is a link
  whose name says it opens a new tab; copy and share results are announced through `role="status"`; every
  control is at least 44 px.
- Not verified, and not counted as done: the system share sheet on real Android / iOS devices, the X intent
  in the X app, and the sheet with VoiceOver and TalkBack.

## Install guidance (PWA-01, #163, 2026-12-20)

- Automated: axe in the component tests on both kinds of guidance (the install button, the iPhone / iPad steps);
  the E2E checks it appears after the start button and never in the installed app.
- The guidance is a paragraph and real buttons: "Add" (secondary, 44 px) and a 44 px close button named "Close the
  Add to Home Screen tip"; the Share icon in the iOS steps is decorative and the step names the button in words.
- Not verified, and not counted as done: installing and opening the app on a real Android phone and iPhone / iPad,
  and the guidance with VoiceOver and TalkBack.

## Translation (TRANS-02, #166, 2026-12-21)

- Automated: axe in the component tests on the settings dialog and on a conversation with a translated, a pending
  and a failed message; Tab order on the top page (the "Translation" row between the Passport entry and Share) and
  in the chat menu (the receiver's switch).
- A translated message keeps its row and place in the conversation: nothing is added to the live region, focus and
  the scroll position do not move (the list keeps following only when the reader was at the bottom). The marker is a
  word ("Machine translated"), not a color; "Show original" is a 44 px button that becomes "Show translation" (focus stays on it; the visible marker says which
  text is shown). "Translating…"
  and "Couldn't translate" are quiet muted text, never an alert. The chat menu switch is `role="switch"`, and when the
  partner has not allowed translation that is said in text linked with `aria-describedby`. No animation is added.
- Not verified, and not counted as done: Chrome's on-device translation on real devices, real Workers AI output and
  latency, screen readers (VoiceOver, TalkBack, NVDA) on translated messages, and native-speaker review of the new
  strings in the seven non-Japanese languages.

## Match alerts (NOTIFY-01, #169, 2026-12-21)

- Automated: axe in the component tests on the settings dialog; Tab order on the top page (the alerts row after the
  Passport entry); the E2E checks one notification on a hidden page and none on a visible one or for a message.
- The sound and the notification are extra cues only: the waiting screen's visual change and its polite live
  announcement of the match stay as they were. The tone is two soft notes, about 0.3 s, with no visual effect, so
  Reduced Motion is unaffected; tab and system mute apply as to any page sound. Both switches are labelled
  `role="switch"` controls with their state; a blocked permission and an unsupported browser are explained in text.
- Not verified, and not counted as done: notifications and sound on real devices and operating systems, Focus / Do
  Not Disturb modes, and screen readers reading a notification.

## Device themes (THEME-01, #170, 2026-12-21)

- Automated: the build checks every contrast pair in every theme (`checkTheme`); the E2E runs axe (WCAG 2.2 AA tags,
  color contrast included) on the top, chat, end and Passport screens in each theme, in Chromium and WebKit, and
  checks the theme is set before `<body>` exists (no flash) and that a corrupt stored value falls back.
- The picker is a native radio group named "テーマ" / "Theme" (arrow keys move and apply); "Match this device" has
  its explanation linked with `aria-describedby`. Switching mid-chat keeps focus, the draft and the connection.
- Forced colors and `prefers-contrast` are unchanged: themes only change the custom properties.
- Not verified, and not counted as done: real devices (iOS Safari's status bar color from `theme-color`), screen
  readers, and native-speaker review of the theme names in the seven non-Japanese languages.

## Topic ideas (ICEBREAK-01, #167, 2026-12-21)

- Automated: component tests for "Use" (fills the empty field, focus returns, nothing is sent, no request),
  Shuffle, Escape (focus back to the field), outside tap and the button hiding while typing; the chat tab order
  includes the button; the E2E opens, shuffles, uses and sends in Chromium and WebKit, and closes with Escape.
- The button has an accessible name and `aria-expanded`; its targets and the card's buttons are 44 px. Colors come
  from tokens (the lime "Use" button has charcoal text).
- Not verified, and not counted as done: screen readers and soft keyboards on real devices, and native-speaker
  review of the ideas in the seven non-Japanese languages.

## Leaving with a goodbye (FAREWELL-01, #168, 2026-12-21)

- Automated: component tests for the three choices, their order and the initial focus on "Keep chatting"; the E2E
  checks the focus, the goodbye before the end and the partner's end screen in Chromium and WebKit.
- The safe choice gets focus first and Escape keeps chatting, so no message goes out by accident (WCAG 3.3.4-style);
  the dialog states the exact text that would be sent. On the partner's end screen the goodbye is a labelled
  `figure` ("相手の最後のメッセージ") after the heading, which still takes focus first.
- Not verified, and not counted as done: screen readers on real devices, and native-speaker review of the goodbyes
  and labels in the seven non-Japanese languages.

## Checklist

### Layout (plan §8.3)

- [x] Mobile: full width, `min-h-dvh` (chat: a fixed `h-dvh` box), `viewport-fit=cover` with
  `env(safe-area-inset-*)` top / bottom and, through the `safe-px` utility, left / right (landscape notch).
- [x] PC: content centered at `--content-max` (560px).
- [x] No horizontal scroll at 320px; long words and URLs wrap (`overflow-wrap:anywhere` in bubbles).
- [x] Soft keyboard: `interactive-widget=resizes-content` (Chrome for Android) and the `visualViewport` fallback in
  `ChatPage` (iOS Safari) keep the composer above the keyboard ([chat-ui.md](chat-ui.md#mobile)).
- [x] Dialogs fit small screens: `max-h-[calc(100dvh-2rem)]` and scroll inside.
- [x] Text uses rem sizes (root 100%) and zoom is not blocked; inputs are 16px, so iOS does not zoom on focus.

### Touch targets

- [x] Every button, link, field, checkbox / radio label and menu entry is at least 44 × 44px (`tap-target`,
  `--tap-target`), including footer links, the legal pages' links and dialog buttons.

### Keyboard (WCAG 2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11)

- [x] Every screen and dialog works with the keyboard alone; Tab order follows the reading order.
- [x] Visible focus everywhere: a 3px `--color-focus` ring (≥ 3:1 on lime, surface and accent). The conversation
  region draws it inside, so the screen edge cannot clip it.
- [x] No keyboard trap, except modal dialogs (native `showModal()`), which Escape closes.
- [x] Escape: closes the chat menu (focus back to the menu button) and every dialog (focus back to its opener; a
  dialog opened from the chat menu returns focus to the menu button, since the menu entry is hidden by then).
- [x] The chat menu closes when focus leaves it.
- [x] Disabled-but-explained actions use `aria-disabled` and stay focusable, with the reason linked by
  `aria-describedby` (search again during the cooldown, retry while waiting, start while the check runs).

### Focus management on screen change

- [x] The App shell (`useScreenFocus`) focuses the new screen's `<h1>` (`tabindex="-1"`, not a Tab stop) and scrolls
  to the top. Reading the focused heading is the announcement; no separate live region repeats it.
- [x] Within a screen: the waiting screen moves focus to the next action (or its heading) on state changes; the end
  and error screens focus their heading on mount; a finished block / report keeps focus in its section.

### Screen readers

- [x] `<html lang>` follows the display language (`ja`, `en`, `ko`, `zh-Hans`, `zh-Hant`), from a manual switch on the landing page (a list whose entries carry their own `lang`) or, on a first visit, the browser's languages; the legal texts, which are Japanese only, keep `lang="ja"`.
- [x] One `<h1>` per screen (landing: the logo, alt "chatpop"); `<main>` on every screen; landing and legal pages
  also have a header / footer, the footer links a labelled `<nav>`.
- [x] Document title per screen: "chatpop" (landing), "<screen> | chatpop" elsewhere; the waiting title follows its
  state, the chat screen is "チャット中 | chatpop".
- [x] Icon-only controls have names (chat menu "メニュー"); decorative SVGs are `aria-hidden`; the send button has
  visible text.
- [x] Live regions are few and quiet: waiting (1 status), chat (composer error, partner messages and failed sends,
  report / block progress), end (requeue ready, safety progress), error (retry ready), human check (status + alert).
  The waiting screen's status region starts empty and only announces later state changes, so it does not repeat
  the heading the shell focuses on arrival; the end and error regions are also empty until something changes.
  Whether a real screen reader reads anything twice on arrival is still to be verified (see Known limits). Chat
  bubbles prefix the author for screen readers.
- [x] State is never shown by color alone (text labels, weight, icons).

### Reduced Motion (plan §8.4)

- [x] All durations come from the motion tokens, which are 0ms under `prefers-reduced-motion: reduce`.
- [x] Button press scale is `motion-safe:` only.
- [x] Waiting bob and match pop: removed (CSS media query and `useReducedMotion`); the chat takes over without the
  320ms delay.
- [x] Chat "new messages" scroll is instant instead of smooth.
- [x] Dialogs have no open / close animation.
- [x] A global safety net in `src/client/styles/index.css` stops any animation, transition or smooth scroll added
  later under Reduced Motion. With it, `transitionend` / `animationend` may never fire: no code may rely on them.

### Contrast

- [x] All pairs in use pass AA ([design-tokens.md](design-tokens.md#contrast-wcag-22-aa), checked by test and by axe
  in the browser). `muted` and `danger` text only appear on `surface`.

## Known limits / not yet done

- **Timed chat is on hold** (2026-12-13, [timed-chat.md](timed-chat.md)): chats have no time limit, so WCAG 2.2.1
  Timing Adjustable does not apply to them. The analysis of a limit against 2.2.1 (#101, #120) is kept in
  `docs/feature-expansion-plan.md` §11.1 for when the feature is reconsidered.

- **Real devices and screen readers are not tested yet**: VoiceOver (iOS / macOS), TalkBack and NVDA need a manual
  pass, as do the iOS Safari soft-keyboard path (`visualViewport`) and landscape notch insets on a real iPhone. The
  soft keyboard was only approximated by a short viewport (see above). Also to confirm with a real screen reader:
  that arriving on a screen reads its heading once (focus) and nothing else.
- On iOS Safari `dvh` does not shrink for the soft keyboard, so a tall dialog's lower part (e.g. the report form's
  buttons) may sit under the keyboard; the dialog still scrolls.
- While pinch-zoomed on iOS, the chat screen ignores the visual viewport and falls back to `h-dvh`, so with the soft
  keyboard up the composer can end up under the keyboard until the zoom is reset.
- The Cloudflare Turnstile widget is a third-party iframe and was not part of the checks; its own accessibility is
  Cloudflare's. The surrounding "human check" section labels it, announces its status and offers a retry button.
- The waiting, chat, end and error screens are wired to the connection (I-18); `useScreenFocus` moves focus on
  every screen change of the client state machine.
- Windows High Contrast / forced colors is not specifically styled; the focus ring uses `outline`, which forced
  colors keeps.
