# Timed chat and mutual extension (on hold)

**Status: on hold, not part of the initial release (v0.1.0).** Decided by the operator on 2026-12-13. Nothing in this
document is on the wire or in the code. Issues: #101 (design), #102 (expiry), #103 (countdown UI), #104 (extension),
#105 (extension controls), #120 (optional time limit); all are open with the `status:on-hold` label in the
"Future: Timed Chat" milestone, outside the initial-release milestones.

## Why it is on hold

- The initial release focuses on the core anonymous chat; a hard 5-minute limit changes how the service feels and
  needs more product validation first.
- WCAG 2.2.1 Timing Adjustable: a limit that one person cannot turn off or extend alone does not conform; the
  agreed remedy (an optional time limit, #120) would have been required before the public launch, adding scope.
- Untimed chats are already bounded by the existing protections: the session lifetime (`sessionTtlMs`), the queue
  timeout, connection and rate limits and the Durable Object cleanup (docs/protocol.md §8). Those stay unchanged.

## What happened so far

- The design below was agreed in #101 (PR #121) and moved into `docs/protocol.md` §11 as a draft.
- Server-side expiry (#102) was implemented in PR #123 (protocol `7`, attachment `6`) and then removed again
  before any release (protocol `8`, attachment `7`; docs/protocol.md §10). The countdown and extension were never
  implemented. The removal is an ordinary commit: reverting it is a starting point if the feature is resumed.
- Lessons from #123, already reflected below: typing at or after `endsAt` answers `stale_match` like any event
  crossing `chat.ended`; an attachment from before `endsAt` must not get a time-dependent deadline on upgrade (the two
  sides are read a moment apart and would disagree).

## Revisiting

Reconsider after the initial release, with real usage: typical chat length, how many chats are abandoned rather
than ended, and feedback from users of assistive technology. Before resuming:

1. Decide again whether a limit is wanted at all, and if so whether it is optional from the start (#120, WCAG
   2.2.1), and update the operator decisions in `docs/feature-expansion-plan.md` §16.
2. Re-check this design against the protocol and code of that time (a resumed implementation bumps
   `PROTOCOL_VERSION` and `ATTACHMENT_VERSION` again; protocol `7` and `8` and attachment `6` and `7` are taken).
3. Remove `status:on-hold` from the issues, assign them to a release milestone and restore their dependencies
   (#85, #106, #30, #35).

The rest of this document is the design as agreed in #101, kept for that decision. Section references (§4–§9) are
to `docs/protocol.md`; "plan §…" to `docs/feature-expansion-plan.md`.

## Settings (`LIMITS`, validated like the others)

| Key | Value | Meaning |
|---|---|---|
| `chatDurationMs` | 300,000 (5 min) | Length of a chat from `match.found` |
| `chatExtensionMs` | 300,000 (5 min) | Added by one granted extension, to the **current** `endsAt` (not to now) |
| `chatExtensionWindowMs` | 60,000 (60 s) | Extension wishes are accepted only in `[endsAt − window, endsAt)`; the client offers the button in that window |
| `chatExtensionRate` | 10 per 60 s (sliding, per session) | `chat.extension.request` + `chat.extension.cancel` together; over it → `rate_limited` (a violation, §8) |

No cap on the number of extensions (operator decision, plan §16): a chat is bounded by the shorter of the two
sessions (`sessionTtlMs`, 24 h), whose expiry ends it as today (`session_expired`). Rationale: a granted extension costs
one alarm re-arm and nothing per second; the chat is idle-hibernated in between (docs/operations.md §5).

## Wire changes

| Direction | `type` | Change |
|---|---|---|
| S→C | `match.found` | + `endsAt` (epoch ms), `serverNow` (epoch ms, the server's clock when sent) |
| S→C | `chat.ended` | `reason` + `expired` (both sides; replaces a separate `chat.expired` event, so the end screen, `lastMatchId`, block and report work unchanged) |
| C→S | `chat.extension.request` | `matchId`, `round` (#104) |
| C→S | `chat.extension.cancel` | `matchId`, `round` (#104) |
| S→sender | `chat.extension.ack` | `matchId`, `round`, `requested: boolean` — the sender's own wish only (#104) |
| S→both | `chat.extension.granted` | `matchId`, `round` (new value), `endsAt`, `serverNow` (#104) |

- `round` counts granted extensions of this match (0 at `match.found`, +1 per grant). A request or cancel whose
  `round` is not the current one is `stale_match`: a wish never carries over into the next round.
- The partner's wish is never sent, in any event, field or timing difference; neither side learns why a chat was not
  extended. There is no "decline" event and nothing about wishes survives the chat.
- Clients show the remaining time as `endsAt − (Date.now() + offset)` with `offset = serverNow − Date.now()` taken
  when the event arrives, recomputed on `visibilitychange`. The client clock only drives the display; it can neither
  extend nor shorten a chat.

## Server state and lifecycle

- At pairing the Coordinator sets one `endsAt = now + chatDurationMs` and writes it, `extensionRound: 0` and
  `extensionRequested: false`, to both sides' records and attachments in the same synchronous step that creates the
  match (`ATTACHMENT_VERSION` bump). An older attachment of a chat must not get a time-dependent deadline on upgrade
  (the two sides are read a moment apart and would disagree); #123 gave it `endsAt = 0`, ending it at once, since it
  belongs to clients of the previous protocol, which reload on their next frame anyway.
  The fields are null outside `MATCHED`; the consistency checks require both sides of a pair to hold the same
  `endsAt` and `extensionRound` (a pair that does not is ended as inconsistent, `partner_disconnected`, as today).
- Deadlines join the existing multiplexed alarm (`earliest of session expiry, queue expiry, chat endsAt`); no new
  alarm, no per-second work, no broadcast.
- **Every event from a `MATCHED` connection first checks `now ≥ endsAt`**: if so, the chat is ended for both with
  `chat.ended{expired}` (idempotent `endChat`), and only then is the event handled, against the new state
  (`chat.send` / `chat.react` / `chat.typing` / `chat.leave` / `chat.extension.*` → `stale_match`, as for any event
  crossing `chat.ended` (§5); `chat.block` / `chat.report` accepted against `lastMatchId`). So a late alarm never lets anything through
  after `endsAt`. The alarm does the same for pairs nobody writes to.
- The alarm ends a chat only if the record's **current** `endsAt` has passed, so an alarm armed for a deadline that an
  extension has since moved ends nothing.
- `chat.extension.request` is accepted only when the sender is `MATCHED`, `round` is current and
  `endsAt − chatExtensionWindowMs ≤ now < endsAt`; earlier → `invalid_state`. It sets the sender's
  `extensionRequested` (repeats change nothing, so one side alone can never grant) and answers `ack{requested:true}`.
  `cancel` clears it and answers `ack{requested:false}` (also idempotent).
- When a request makes both wishes true, in the same synchronous step: `endsAt += chatExtensionMs`, `round += 1`, both
  wishes false, both attachments written, alarm re-armed, then `granted` to both. The requester gets `granted`
  instead of `ack`.
- Hibernation: the fields are restored from the attachments with the rest of the record (ADR-003); a chat whose
  `endsAt` passed while hibernated is ended by the alarm or the first event, as above.
- A reconnect still ends the chat (ADR-004), so there is no path that resets or reuses a deadline.

## Races (DO handles one event at a time)

| Case | Outcome |
|---|---|
| Message / reaction / typing arriving at or after `endsAt`, before the alarm ran | Chat ended `expired` first, then `stale_match`; nothing relayed |
| Message accepted just before `endsAt` | Delivered before `chat.ended{expired}`; nothing follows `chat.ended` |
| Second wish arriving at or after `endsAt` | Expired first; the wish is `stale_match`; no extension |
| Both wishes in the window | The later one grants; one `granted` to each side |
| Both sides request "at the same time" | Processed one after the other: the first gets `ack{true}`, the second grants |
| Same side requests repeatedly | `ack{true}` each time (rate-limited); never grants alone |
| Cancel crossing the grant | Cancel carries the old `round` → `stale_match`; the sender already has `granted` and shows the extended chat |
| Request / cancel with an old `round` (replayed or late) | `stale_match` |
| Request before the window | `invalid_state` (client offers the button only inside the window, see below) |
| Stale alarm (armed for a deadline an extension moved) | Re-checks the record; ends nothing; re-arms for the next deadline |
| `chat.leave`, block, close, replacement, session expiry vs expiry | Whichever is handled first ends the chat with its reason; the other finds no match (`stale_match`, or nothing for closes). Each side gets exactly one `chat.ended` |
| Next (#113: `chat.leave` + `queue.join` after the cooldown) at the boundary | If `expired` came first, the client is already on the waiting screen; the `chat.ended{expired}` arriving there and the `stale_match` for its leave change nothing; the join proceeds after the cooldown. A pending wish is dropped with the chat |
| Partner's wish pending when the chat ends any other way | Dropped with the chat; never reported to anyone |
| Block / report after `expired` | Accepted against `lastMatchId` (end screen), as after any end |
| Reconnect during a chat | Ends the chat (existing); the new connection starts `IDLE` with no deadline |
| Emergency stop | Ends everything as today (§9) |

Client window: the client enables the button at `endsAt − chatExtensionWindowMs + 1 s` by its corrected clock, so the
residual offset error (about the network latency) cannot produce an early `invalid_state`; it hides the button at
`endsAt`.

## Test plan (#102 – #105)

- **#102 (Workers integration):** `endsAt` / `serverNow` in `match.found`; alarm expiry of an idle pair (both get
  `expired` once); every event type at and after `endsAt` before the alarm (ended first, then `stale_match`, nothing
  relayed); message just before `endsAt` delivered first; block / report after expiry; leave / close / session expiry
  vs expiry (one `chat.ended` each); hibernation restore keeps `endsAt` and expires correctly; inconsistent pair
  ended; stale alarm; attachment upgrade; old-version client rejected. Unit: the deadline in the multiplexed alarm.
- **#103 (components, E2E):** countdown from `endsAt` + offset (skewed client clock still correct), `tabular-nums`
  fixed width, `visibilitychange` recompute, no per-second announcement, announcements at the window and at the end,
  end screen "時間になりました" with report / block, every locale, 320–1440 px; E2E with a shortened duration.
- **#104 (Workers integration):** window boundaries (`invalid_state` before, `stale_match` at/after `endsAt`), one
  side repeating never grants, grant from the current `endsAt` with `round + 1` written to both attachments and the
  alarm re-armed, cancel / grant crossing, old `round`, rate limit and violations, the partner's wish never visible
  in any frame to the other side, wishes gone after the chat and never stored, hibernation in the middle of a pending
  wish.
- **#105 (components, E2E):** button only inside the window, own-wish state and cancel, `+5:00` badge (Reduced Motion:
  fade only), announcement on grant, no hint about the partner, both browsers extending in E2E.
