# chatpop POP Passport — design and implementation plan

Status: design approved (PASS-01, #140). The operator decided every question in §13 on 2026-12-14; #141–#144
follow those decisions. Implemented: stamp collection (PASS-02, #141), backup and restore (PASS-03, #142; no screens yet). After implementation, `docs/protocol.md`, `docs/architecture.md`,
`docs/threat-model.md`, `docs/operations.md` and `docs/deployment.md` become the source of truth.
Plan IDs (PASS-01 …) are not GitHub issue numbers; the mapping is in §14.

POP Passport is an optional collection of stamps: one for each country or region a chat partner connected from.
It is an extension independent of the initial release (v0.1.0): it blocks neither #30 nor #36.

## 0. Principles

- No account, free, no ads, nonprofit, everything inside Cloudflare, existing architecture and design system.
- Optional and out of the way: a user who never opens Passport sees the chat exactly as today.
- Chat bodies and per-chat history are never persisted. No heavy gamification (no ranking, streaks, badges).
- Cloudflare D1 is added **only** for the optional Passport backup. Reports, blocks and limit state stay in
  Durable Object SQLite. No KV, R2, Queues, external database or matching redesign.
- No money or ranking depends on a stamp, so protection is proportionate: the server decides, forged data cannot
  reach the backup, and nothing more elaborate is built.

## 1. What exists today (`main` a8caf4c) and what changes

| Area | Today | With Passport |
|---|---|---|
| Country / region | Self-declared in the optional profile (`ProfileSchema`, `src/shared/geo`), shown to the partner in `match.found`. No IP-derived location is used anywhere | Unchanged. Stamps use a second, separate value: `request.cf.country`, only with consent (§3) |
| WebSocket upgrade (`src/server/routes/websocket.ts`) | Forwards only `sessionId` and its expiry to the Coordinator | Also forwards a validated country code (or none). Still no IP read |
| Coordinator DO + attachment (`ATTACHMENT_VERSION` 7) | Relays messages without storage writes or alarms (`cost.test.ts`) | A few attachment fields and one award decision per match (§4). No storage write, no alarm, no D1 |
| Protocol (`PROTOCOL_VERSION` 10) | No Passport events | `queue.join.passport`, `passport.stamp`; version 11 (§8) |
| Session | Stateless signed `__Host-chatpop_session` cookie, 24 h | Untouched. Passport gets its own credential with its own lifecycle (§6) |
| Server storage | DO SQLite: `session_limits`, `blocks`, `reports`. "No external DB" is a stated rule | D1 database with two tables (§5): a deliberate, scoped exception to that rule |
| Client storage | LocalStorage: display language, reaction preference, legal state | One more key for Passport settings and stamps (§5.1) |
| HTTP API | `/api/session`, `/api/online`, `/api/ws` | `/api/passport/*` (§7) |
| Secrets and vars | `SESSION_SECRET`, `TURNSTILE_SECRET_KEY`, `EMERGENCY_STOP` | A stamp-signing secret and a Passport stop variable (§11) |
| Legal texts | Japanese drafts with `TODO(operator)` | New facts to add as drafts (§12); statements such as "location is not derived from the IP address" must be reworded |

Documents that currently say the opposite and are updated by the implementing PRs: the threat model row "Partner
identification" (no location is ever sent), `feature-expansion-plan.md` §4.3 (no IP-based estimate; that stays true
for the profile), and the "no external DB" rule in `AGENTS.md`-level descriptions and issue templates.

## 2. Feature summary

- A user earns the stamp of the country / region the partner **connects from**, once both sides have each had at
  least one message accepted and relayed in that chat. One stamp per country / region; duplicates change nothing.
- Stamp countries are the current ISO 3166-1 codes of the existing dataset (`isCountryCode`, about 250). `other`,
  unknown, missing or special values earn nothing. No subdivisions.
- Two independent settings, both off by default: **collect stamps** (use Passport) and **share my connection
  country** (let partners earn my stamp). Neither is needed to chat. Sharing is not a condition for collecting.
- The collection lives in LocalStorage. An optional backup stores it in D1 and syncs it between devices; a
  recovery phrase (Japanese UI: 「復活の呪文」) restores it on another device or browser.
- Optional Passport nickname (same rules as the chat nickname, `NicknameSchema`): duplicates allowed, changeable,
  removable, not a login id, not searchable. May be prefilled once from the chat nickname; the two are never linked.
- A share image generated in the browser (§10).

Out of scope: accounts, email, social login, friends, DMs, public Passport pages, search, rankings, login bonuses,
streaks, badge systems, per-chat or per-partner history, subdivision stamps, GPS, paid features, ads. The on-hold
time-limit feature (#101–#105, #120) is not part of this work.

## 3. Connection country and consent

- **Source.** `request.cf.country` at the WebSocket upgrade, in the Worker. Accepted only if it is in the generated
  ISO list; anything else (absent in local development, special or unassigned codes) becomes "none". Country
  granularity only: IP address, city, coordinates, ASN and time zone are never read or stored.
- **Meaning.** It is where the network connection appears to come from. A VPN, proxy, roaming or travel makes it
  differ from where someone lives; it is not proof of nationality or residence. The consent text and the Passport
  screen say so.
- **Consent.** The client sends `passport: { collect, shareCountry }` with every `queue.join` (default false).
  A partner can earn a user's stamp only when that user's current join said `shareCountry: true`. Turning it off
  applies from the next join; nothing already issued is recalled (it lives on the partner's device).
- **Where the value is held.** The Worker passes the code to the Coordinator in an internal header; the Coordinator
  keeps it in that connection's attachment and drops it with the connection. It is used for nothing but the award
  in §4, never logged, never sent except inside a stamp, never written to storage. It is held this way before
  consent too, so a settings change needs no reconnect (decided, Q2).
- **What the partner learns.** A stamp reveals the sharing user's connection country to that one partner, even when
  the profile country is blank or different. That is exactly what the consent covers, and the text must say it.

## 4. Stamp award (Coordinator) and signed stamps

1. Each side's attachment gets `sent` (a message of this match was relayed) and the match gets one `awarded` mark.
   Both reset when the match ends. Attachment version 8; version 7 is still read (fields default to off).
2. When a relayed `chat.send` makes both `sent` flags true and `awarded` is false, the Coordinator sets `awarded`
   and, for each side that collects and whose partner shares a valid country, sends that side
   `passport.stamp { matchId, stamp }`. The decision is one synchronous step, like every matching transition;
   signing and sending follow it and are dropped harmlessly if the chat has ended meanwhile.
3. Nothing is written to DO storage, no alarm is armed, D1 is not involved. Attachment updates happen at most
   twice per match per side. A D1 outage cannot affect this path.

**Signed stamp.** `p1.<country>.<issuedAt>.<tag>`: `tag` is HMAC-SHA-256 over the rest with a dedicated Worker
secret (same pattern as `src/server/session/token.ts`, constant-time verification). It contains no session, match,
partner or Passport identifier.

- The device stores stamps as these tokens. Only tokens that verify are ever merged into D1, so an edited
  LocalStorage can change what one browser displays but cannot reach the backup or another device.
- Stamps are **bearer** tokens, not bound to an earner (Q3). Binding would need a stable identifier sent on the chat
  path, which is exactly the lasting chat ↔ Passport link this design forbids, and it would not stop two people
  from sharing a token deliberately. With no ranking or value attached, that is accepted.
- The collection from before backup was enabled is simply the device's tokens: enabling backup uploads them.
- Multi-device: the server answers every sync with a freshly signed token per stored country, so every device
  holds the whole collection as tokens and can re-create a backup later.
- Secret rotation: verification accepts the current and one previous key; an older, never-synced token can no
  longer be backed up (it still displays).

## 5. Persistence

### 5.1 LocalStorage (one versioned key)

Settings (`collect`, `shareCountry`), nickname, stamps (`country → token`), countries not yet seen as "new",
backup state (`on`, pending nickname change, "needs sync"). **Never** the recovery phrase, the sync token or the
Passport id. Corrupt or unknown data is discarded like the existing preferences. The UI explains that clearing
browser data deletes a collection that has no backup.

### 5.2 D1

```sql
CREATE TABLE passports (
  id             TEXT PRIMARY KEY,           -- random 128-bit id; never sent to any client
  display_name   TEXT,                       -- optional nickname (NicknameSchema), NULL when unset
  country_codes  TEXT NOT NULL DEFAULT '[]', -- JSON array of verified ISO 3166-1 codes, sorted, unique
  recovery_hash  TEXT NOT NULL UNIQUE,       -- SHA-256 of the recovery phrase
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,           -- last change of stamps or nickname
  last_active_at INTEGER NOT NULL            -- coarse; moved only when a credential is renewed (retention)
) STRICT;

CREATE TABLE passport_sessions (
  token_hash  TEXT PRIMARY KEY,              -- SHA-256 of the sync token
  passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX passport_sessions_passport ON passport_sessions (passport_id);
CREATE INDEX passport_sessions_expires  ON passport_sessions (expires_at);
```

- **JSON set, not a child table.** The set is bounded (about 250 codes, under 2 KB), always read whole, and one
  row keeps every sync at one row written. Merge is a single statement (`json_each` of the stored and the new
  codes, `UNION`, `json_group_array`) guarded by "only if the result differs". A D1 database processes queries
  one at a time and a statement is atomic, so concurrent devices lose nothing and duplicates write nothing.
- No `users` table, no email, no profile fields, no per-stamp time, no source match, no session id of the chat.
- Deleting a Passport and its credentials is one `batch()` (one transaction), not left to the cascade alone.
- Both credentials are high-entropy random values, so an unsalted SHA-256 is sufficient; no password KDF.

### 5.3 Sync rules

- With backup on, D1 is the source of truth; the device shows D1's set plus its own unsynced tokens.
- Writes happen only on a new stamp or a settings change. A failed request leaves the change on the device and it
  is retried on next use (app open, Passport screen, next stamp). No periodic polling; the device pulls when the
  Passport screen opens.
- Stamps: set union. Nickname: the last accepted write wins; on restore the server's value wins over the
  device's.
- Requests are idempotent, so a replayed or repeated sync is harmless.

## 6. Recovery phrase and sync credential

| | Recovery phrase | Sync token |
|---|---|---|
| Purpose | Reach the backup from a new device or browser | Routine sync from a device that already has access |
| Form | 26 characters of Crockford base32 from the CSPRNG (130 bits), shown in groups; case, spaces and hyphens ignored on input (Q4) | 256 random bits |
| Client side | Shown once after issue or reissue, copy button; never stored | `__Host-chatpop_passport` cookie: `Secure; HttpOnly; SameSite=Strict; Path=/` |
| Server side | `recovery_hash` only | `token_hash` only, with expiry (180 days, renewed when past half, Q5) |
| Revoked by | Reissue, backup deletion | Sign-out of the device, reissue (all other devices), backup deletion, expiry |

- The phrase does not contain the collection; it is only the credential for the backup.
- A Passport is always resolved from a credential. No endpoint accepts a Passport id, and the id is never sent to
  a client, so there is no identifier to guess or swap (IDOR).
- The Passport cookie's lifecycle is separate from the chat session. `/api/session` and `/api/ws` never read it and
  `/api/passport/*` never reads the session cookie, so the server never holds the two together in one record.
- Reissue: from an authenticated device; replaces `recovery_hash` and removes every other device's token.
- Delete server backup: removes the row and all tokens. Other devices then get "backup gone", fall back to
  on-device mode and never re-create the backup by themselves, so deleted data is not resurrected. Re-enabling is
  an explicit action and creates a new Passport with a new phrase.
- Reset this device: clears the LocalStorage key (and signs the device out if backup is on). The server backup is
  untouched. The two actions are separate and separately confirmed.
- Users are told: if the phrase is lost and no signed-in device remains, the Passport cannot be restored; nobody,
  including the operator, can look it up.

## 7. Passport API (`/api/passport`, Worker / Hono)

All routes: same-origin `Origin` check, JSON bodies with strict Zod schemas, `Cache-Control: no-store`, existing
security headers, fixed-category logs, 503 when the Passport switch or the emergency stop is on.

| Route | Auth | Effect |
|---|---|---|
| `POST /` | Turnstile | Enable backup: create the Passport from the device's verified stamps and nickname; returns the phrase once and sets the cookie |
| `GET /` | cookie | Current nickname and stamps (signed) |
| `PATCH /` | cookie | Merge stamps and / or set or clear the nickname; returns the merged state |
| `POST /restore` | Turnstile + phrase | Sets the cookie, merges the device's stamps, returns the state. A wrong phrase gets one generic error |
| `POST /recovery` | cookie | Reissue the phrase; revokes the old one and other devices |
| `DELETE /session` | cookie | Sign this device out (backup stays) |
| `DELETE /` | cookie | Delete the backup and every credential |

Abuse limits without IP state (Q7): Turnstile on the two unauthenticated routes (bounds mass creation and guessing
traffic; guessing a 130-bit phrase is infeasible anyway); a device cap per Passport (oldest token replaced); the
stamp set is bounded by design; request body size caps; expired tokens and Passports past retention are deleted in
small bounded steps during create / restore (no Cron Trigger); a global cap on stored Passports with a fixed log
category when reached.

## 8. Protocol and hibernation

- `queue.join` gains optional `passport: { collect: boolean, shareCountry: boolean }`.
- New server event `passport.stamp { v, type, matchId, stamp }`, sent at most once per match and side, only while
  `MATCHED`. Clients that do not collect never receive it.
- `PROTOCOL_VERSION` 11; old tabs reload through `unsupported_version` as usual. No client event carries a country.
- Hibernation: all Passport state on the chat path is in the attachment (well under the 2 KiB limit) and is
  restored with it. The heartbeat auto-response is unchanged; Passport adds no timers, alarms or storage rows, so
  the Coordinator hibernates exactly as before.

## 9. UI and UX

- **Entry.** One quiet link on the top page (with the collected count once there is one), outside the profile
  form and the start button. Starting a chat takes the same steps as today.
- **Passport screen and its settings** (two static routes, sections rather than more screens; §9.1): title (nickname or "My Passport"),
  count, grid of collected and uncollected countries using the existing `Flag` and `regionLabel`; settings
  (collect, share connection country with its explanation, nickname); backup (state, enable, phrase, restore,
  reissue, sign out, delete, reset) with the existing `Dialog` for confirmations; share.
- **New stamp in chat.** A small non-modal notice away from the composer and the reaction bar: no focus move, no
  scroll change, no overlap with Next or the menu, announced once (`ChatAnnouncer`), static with reduced motion.
- **Design.** Acid Green tokens, existing logo, typography and icons; no emoji or decoration on the logo; no
  gradients, glass, heavy shadows or card stacks. Mobile first.
- **World map.** Not in the first version (Q9): map data adds a licence and bundle cost, and a map is hard to make
  accessible; the grid already shows collected and uncollected.
- **Accessibility** (WCAG 2.2 AA target, no conformance claim): keyboard and screen-reader operation, state never
  by flag or color alone (text and an icon shape), tap targets, reduced motion, 320 px.
- **i18n.** `Localized` copy for all eight shipped display languages (ja, en, ko, zh-Hans, zh-Hant, es, fr, th);
  a missing locale is a type error.

### 9.1 Screen structure, flows and wireframes (proposal)

A proposal at wireframe level, built from what exists: static pages chosen by URL path and reached by plain links
(`staticPages` in `src/client/App.tsx`, as `/terms`), the chat flow screens, and the base components (`Button`,
`Dialog`, `Input`, `Logo`, `StatusMark`, `Flag`, `Combobox`). No high-fidelity mockup or Figma file is planned. The
final UI is worked out on the design system in #143 and reviewed by the operator before implementation starts (Q15).

| Where | What is added | Notes |
|---|---|---|
| Top page | One text link "POP Passport" (with the count once there is one) in the footer link row (moved under the start form in PASS-06) | The start button stays the only primary action; no new field, step or dialog before a chat |
| `/passport` | Title (nickname or "My Passport"), count, stamp grid, Share, link to settings | A static page like the legal pages; works without a session, a connection or Turnstile |
| `/passport/settings` | Nickname, collect stamps, share my connection country, backup and recovery phrase, restore, delete and reset | One page of sections; confirmations and the phrase use the existing `Dialog` |
| Chat screen | A small toast under the header when a stamp is new | Text and flag only, no link (leaving the page ends the chat, ADR-004), disappears by itself |

Two pages, no wizard: a first visit to `/passport` with nothing collected shows a short explanation and the two
switches inline instead of a separate onboarding step. The end screen gets nothing new.

```text
Top page                          /passport                         /passport/settings
+----------------------------+    +----------------------------+    +----------------------------+
|                 [Language] |    | < Back          [Settings] |    | < Passport                 |
|          chatpop           |    | My Passport                |    | Nickname  [____________]   |
|          tagline           |    | 12 / 249 collected         |    |                            |
|  nickname / age / country  |    | [ Share ]                  |    | [ ] Collect stamps         |
|  [        Start         ]  |    |                            |    | [ ] Share my connection    |
|  free / no ads / consent   |    | Collected                  |    |     country   (explanation)|
|                            |    | [JP] [KR] [FR] [BR] ...    |    |                            |
|  Terms  Privacy  Contact   |    | Not collected yet          |    | Backup: off / synced /     |
|  POP Passport (12)         |    | ( ) Albania  ( ) Algeria ..|    |   pending / unavailable    |
+----------------------------+    +----------------------------+    | [ Turn on backup ]         |
                                                                    | [ Restore with a phrase ]  |
Chat screen                                                         | [ New recovery phrase ]    |
+----------------------------+                                      | [ Sign out this device ]   |
| partner / country   [Next] |                                      |                            |
| ( New stamp: [FR] France ) |                                      | [ Delete server backup ]   |
|                            |                                      | [ Reset this device ]      |
|  messages                  |                                      +----------------------------+
|  [reactions]               |
|  [ composer         ][>]   |
+----------------------------+
```

Main flows:

1. **Start collecting.** Top page → `/passport` → turn on "Collect stamps" (and, separately, "Share my
   connection country" after reading its explanation) → back → Start as usual.
2. **Earn a stamp.** Chat → both sides send a message → toast → the stamp is in `/passport` the next time it is
   opened. Nothing to tap; ending the chat and Next behave as before.
3. **Turn on backup.** Settings → "Turn on backup" → human check → dialog shows the phrase once with Copy and the
   loss warning → state becomes "synced".
4. **Restore on another device.** Top page → `/passport` → settings → "Restore with a phrase" → enter the phrase →
   human check → collection appears and backup is on.
5. **Share.** `/passport` → Share → preview of the image → system share sheet, or "Save image" and "Copy link".
6. **Delete.** Settings → "Delete server backup" or "Reset this device", each with its own confirmation naming
   what is removed and what stays.

Leaving the top page for `/passport` is a normal navigation, as for the legal pages. Decided in the UI review
(#143): the profile typed on the top page survives it, kept in `sessionStorage` only when the Passport link is
followed and removed as soon as the top page reads it back (`src/client/features/landing/draft.ts`).

**As built (#143).** The operator reviewed a mockup of every screen and state on the design system before
implementation (Q15) and approved it. Built as reviewed, with these details settled on the way:

- The entry is the last link of the footer row, with a stamp icon and the count in brackets once there is one.
- Collected countries are a two-column grid (three from a wide container) of flag, name and a check mark, with a
  "NEW" badge (and screen-reader text) on the ones collected since the page was last opened; the countries not
  collected yet are a folded list with a dashed-circle mark. Names wrap instead of being cut off.
- Settings: "Reissue the phrase" and "Disconnect this device" also ask for confirmation (they sign other devices or
  this one out). Resetting this device first disconnects it from its backup when one is on, so it stops counting
  as one of the backup's devices; the backup itself stays.
- The phrase dialog warns before the page is left (`beforeunload`) while the phrase is on screen.
- The chat notice is a pill laid over the top edge of the messages under the header for 5 s; it neither slides nor
  fades, so reduced motion needs no other variant. Its own polite live region announces it (not `ChatAnnouncer`).
- Share: the dialog previews the canvas itself (no `blob:` image, so the CSP is unchanged).

**Installed app (PWA-01, #163).** An app added to the home screen can keep its storage apart from the browser
(iPhone and iPad give it its own), so stamps collected in Safari do not appear in the installed app and the other way
round. Nothing new is built for this: the settings say so under the recovery phrase heading, and the existing backup
and recovery phrase move the stamps.

**Restyled (PASS-06, #156).** After PASS-05 the operator reviewed a second mockup for a more collection-like look
and approved it; behaviour, data and the API did not change. The entry moved from the footer to a row under the
start form (stamp icon, name, tagline, count, chevron). `/passport` shows a large count, the collected countries as
lime tiles (flag and name, the "NEW" badge) ending in a locked tile that opens the countries not collected yet, and
a full-width charcoal Share button with the backup state under it; the back and settings links are icon buttons
with accessible names. Settings are grouped by dividers, and the backup is one switch: on runs the human check and
shows the phrase, off asks to disconnect this device (the server backup stays; deleting it is separate).

## 10. Sharing

A PNG drawn on a canvas in the browser: collected flags, count, the nickname when one is set (always shown, no toggle; Q14), the official logo and the
service URL. Shared with the Web Share API where files are supported, otherwise "save image" and "copy link".
No external image API, no upload or server-side storage, nothing posted automatically. The image never contains
the phrase, any id or credential, or anything about partners. Copy candidates, reviewed in #143:
"Meet strangers. Collect the world." / "Little chats. A big world." / 「世界中の人と話して、世界を集めよう。」
Chosen in #143 (Q14): 「世界中の人と話して、世界を集めよう。」, translated into each display language
(`PASSPORT_COPY.tagline`). The image's title is the Passport's title ("<nickname>'s Passport", or "My Passport"); at
most 45 flags are drawn and the count tells the rest.
Edited images are not prevented.

## 11. Security, privacy and operations

| Concern | Measure |
|---|---|
| Claiming an arbitrary country | No client field carries a country; only HMAC-verified stamps are merged; the secret is dedicated |
| Reading or changing someone else's Passport (IDOR) | No id in any request; access only through the token or phrase hash |
| CSRF | `SameSite=Strict` `__Host-` cookie, exact Origin check, JSON only |
| Credential leakage | Hashes only on the server; phrase and token never in LocalStorage, URLs, logs, error bodies or images; phrase shown once |
| Replay | Merges and deletes are idempotent; a revoked token or phrase matches nothing |
| Guessing the phrase | 130 bits; Turnstile on restore; one generic error |
| Mass creation / storage growth | Turnstile on create, bounded row size, device cap, global cap, retention purge |
| Resurrection after deletion | Deletion revokes every credential; devices never re-create a backup on their own |
| Linking chat and Passport | Separate cookies and routes; no chat session id, match id or partner id in D1 or in a stamp; the award path knows no Passport |
| Location privacy | Country only, with consent, off by default, per join; not logged or stored beyond the connection |
| XSS | Nickname validated by `NicknameSchema` and rendered as plain text; canvas text from validated values |
| Availability | No D1 call on the chat path; Passport API failures leave changes queued on the device |

**Never stored:** email, a real-name field, age, gender, residence, raw IP, city, coordinates, chat bodies,
per-chat history, partner identifiers, the match a stamp came from, any lasting mapping between a chat session and
a Passport. Because a nickname may contain a real name and the Passport id is a lasting identifier, chatpop never
states that "no personal information is held".

**Retention and deletion.** A backup lives until the user deletes it or it has been unused for the retention
period (Q6); tokens expire as in §6. Deletion removes the rows at once. D1 Time Travel is always on and cannot be
disabled: the database can be restored to any minute of the last 7 days (Workers Free) or 30 days (Workers Paid),
so deleted data remains recoverable by the operator for that window and no longer. The operator restores only for
disaster recovery; the privacy policy states the window.

**Operations.**

- Switch: a validated `PASSPORT` config (build: hides the entry and sends no flags) and a server variable that
  stops the Passport API and stamp issuing without touching chat. Default: on once built (Q10). It is kept as
  the Passport-only emergency stop. The policy texts describe Passport before it reaches users: with the
  service's first publication if Passport is built by then, otherwise before the release that adds it.
- Environments: separate D1 databases for staging and production, bound per environment with the same binding
  name (#32). The database id is an environment identifier and is not committed. Location and jurisdiction are
  fixed when a database is created (Q8). Creating databases and applying migrations are operator steps in
  `docs/deployment.md`, never done by an agent without approval.
- D1 over its limits or unavailable: the API answers "unavailable", devices keep their changes and retry later;
  chat, matching and on-device collection continue.
- Dependencies: none expected (D1 binding types come from `wrangler types`; hashing and HMAC use Web Crypto).

## 12. Cost (Cloudflare pricing pages as read on 2026-12-14; they change)

| | Workers Free | Workers Paid ($5 / month minimum) |
|---|---|---|
| D1 rows read | 5 million / day | 25 billion / month included, then $0.001 per million |
| D1 rows written | 100,000 / day | 50 million / month included, then $1.00 per million |
| D1 storage | 5 GB (500 MB per database) | 5 GB included (10 GB per database), then $0.75 per GB-month |
| D1 queries per Worker invocation | 50 | 1,000 |
| Time Travel | 7 days | 30 days |
| Worker requests | 100,000 / day | 10 million / month included |

No egress or per-query charge. Rows read are rows scanned and every index adds a written row, so all lookups go
through a primary key or unique index. Over the Free daily limits D1 returns errors until 00:00 UTC (Passport sync
pauses; chat is unaffected).

Rough usage per action: create about 6 rows written; a new stamp or nickname change 1 row written and about
3 read (measured in #144: 9 written on create with the indexes, and a dozen or more read per upload, growing with
the collected countries; docs/operations.md §5); opening the Passport screen about 2 read and no write; a stored Passport about 1 KB with indexes.

| Early-stage scenario | D1 writes / day | D1 reads / day | Storage | Extra Worker requests / day |
|---|---|---|---|---|
| 1,000 daily users, 30% with backup | about 1,000 (1% of Free) | about 3,000 | under 1 MB | about 1,000 |
| 10,000 daily users, 30% with backup | about 10,000 (10% of Free) | about 30,000 | a few MB | about 10,000 |

D1 itself stays inside the Free allowances at this scale and costs nothing extra on Paid. What moves the account
to Workers Paid is the existing chat traffic (Worker requests and Durable Object requests per day), not Passport;
Passport adds a few percent to Worker requests. Target for all of Cloudflare: about $0 (Free) to $5 (Paid) per
month. This is a target, not a guaranteed ceiling: application limits do not cap the bill (threat model), and
usage notifications are set with #34.

## 13. Operator decisions

| # | Question | Options | Recommendation | Decision (2026-12-14) |
|---|---|---|---|---|
| Q1 | Add D1, an exception to "no external DB"? | A: D1 for Passport backup only. B: on-device only, no backup or restore | A | A |
| Q2 | Connection country before consent | A: kept in the connection attachment, used only when the join consents. B: the client declares consent before connecting and the Worker forwards nothing otherwise (a settings change needs a reconnect) | A, stated in the privacy policy | A |
| Q3 | Stamp binding | A: bearer tokens. B: bound to a device key (adds a stable identifier on the chat path) | A | A |
| Q4 | Recovery phrase format | A: 26-character base32 in groups. B: 12 English words (needs a word list). C: Japanese kana string | A in every language, labelled 「復活の呪文」 in Japanese | A |
| Q5 | Sync credential lifetime | 30 / 180 / 365 days, renewed on use | 180 | 180 days |
| Q6 | Retention of unused backups | A: 24 months. B: 12 months. C: never deleted | A, shown in the UI | A |
| Q7 | Abuse limits | A: Turnstile + caps, no IP state. B: add the Workers Rate Limiting binding keyed by IP (changes the "no IP-based state" stance) | A; revisit B if abused | A |
| Q8 | D1 location | A: automatic. B: a location hint. C: a jurisdiction (cannot be changed later) | Decide with the `cross-border` legal item; A otherwise | A |
| Q9 | World map | A: none in v1. B: add a map | A | A |
| Q10 | Launch | A: built but off until the policy texts are final and the operator switches it on. B: on by default | A | B, on condition that the policy texts cover Passport before it reaches users |
| Q11 | Reissue revokes other devices | A: yes. B: phrase only | A | A |
| Q12 | Which codes are stamps | A: every ISO 3166-1 code in the dataset, territories included. B: a curated list | A | A |
| Q13 | Plan | A: start on Workers Free. B: Workers Paid from the start (30-day Time Travel, higher limits) | A, unless chat traffic already needs Paid | A |
| Q14 | Share copy and whether the nickname appears on the image | Candidates in §10; nickname off / on by default | Chosen in #143; nickname off by default | Nickname shown whenever set, no toggle; copy: 「世界中の人と話して、世界を集めよう。」, translated (#143) |
| Q15 | UI design review | A: the operator reviews the final UI design (screen structure of §9.1 applied to the design system, all states) before #143 is implemented. B: review in the implementation PR only | A | A (reviewed and approved in #143) |

**Privacy policy and terms** (drafts stay drafts; facts added in #144 with new `TODO(operator)` keys in
`docs/legal-review.md`): use of the connection country with consent and its disclosure to the partner; what the
backup stores, where (Cloudflare D1) and for how long; the Passport cookie and the LocalStorage key; deletion and
the Time Travel window; that the phrase cannot be recovered; removal of any wording that no personal information
is held or that location is never derived from the connection.

## 15. Verification (PASS-05, #144, 2026-12-15)

Evidence for every item of #144, all run locally (`pnpm test`, `pnpm test:e2e`, `pnpm test:e2e:webkit`); nothing
was measured or tested on a deployed environment (operator, #32 / #34). Test files: `I` =
`tests/integration/workerd/passport.test.ts`, `B` = `tests/integration/workerd/passport-backup.test.ts`, `U` =
`tests/unit/passport.test.ts` and `tests/unit/passport-backup.test.ts`, `C` = `tests/unit/client/passport-*.test.ts*`,
`E` = `tests/e2e/passport*.spec.ts`, `A` = `tests/e2e/a11y.spec.ts`.

| Area | Item | Evidence |
|---|---|---|
| Functional | Award rule (collect × share, after both sent, once per match, not after the end) | I "stamp award" (the matrix, "issues at most one stamp per match and side", "sends no stamp once the chat has ended"); E (two browsers) |
| | Consent on / off / withdrawal, per join | I "applies consent per join"; C store "keeps the settings independent and sends only those that are on"; E "switches on /passport, a new-stamp notice in the chat, …" |
| | Duplicates | I "at most one stamp per match"; C "stores a new stamp once … ignores duplicates"; B "merges stamps idempotently" |
| | Unknown countries | I "connection country at the upgrade" (missing, `XX`, `T1`, malformed header); U "never signs a country outside the dataset" |
| | Nickname | B "sets / clears the nickname by last write"; C (settings: validation, saved, restored nickname wins) |
| | Share | C (share dialog: Web Share with files, save image and copy link fallback, image description); A (share dialog in every language); the image holds the title, count, flags, logo, share line and host only (`shareImage.ts`) |
| Security | IDOR | B "reads and merges with the cookie only; nothing without it or with another device's"; U "accept only known fields and never a Passport id" |
| | CSRF | B "refuses GET when the browser says it is cross-site …", "refuses a failed human check, a cross-site request, a non-JSON or oversized body" |
| | Replay | B "merges stamps idempotently", "delete removes the backup and every credential; a stale device cannot bring it back" |
| | Forged or edited stamps and LocalStorage | U "refuses tampered, foreign and malformed stamps", "refuses a non-canonical tag spelling"; B (a foreign-key stamp is left out of a merge); C "drops stamps under the wrong country, malformed stamps …" |
| | Credential handling | U "generates a 256-bit sync token … stores only SHA-256 hashes", "uses its own __Host- cookie"; C "the phrase is returned once and stored nowhere"; restore input has autocomplete and spellcheck off |
| | Restore abuse limits | B "answers every wrong phrase the same way and writes nothing", "keeps at most maxDevices signed-in devices"; Turnstile on create and restore |
| | Log audit | `tests/unit/log-audit.test.ts`; B "logs nothing that identifies a backup, a credential or a nickname" |
| | Secrets in URLs or images | No credential in any URL (routes take none); the share image and link carry no id, phrase or token (C, `shareImage.ts`) |
| | `security-review` skill | Run on this branch: no high-severity finding; residual risks recorded in `docs/threat-model.md`; anything exploitable would be reported privately (`SECURITY.md`) |
| Sync | Two devices | B "loses no stamp when two devices merge at the same time" |
| | Offline changes | C "uploads a new stamp or nickname, and keeps the queue across a failure and a reload", "shares one request between concurrent syncs …" |
| | Restore, reissue | B "restore (POST /api/passport/restore)", "reissue invalidates the old phrase and every other device"; E (back up and restore across browser contexts) |
| | Delete then stale device | B "delete removes the backup …; a stale device cannot bring it back"; C "never re-creates it when the server no longer knows the device" |
| | Device reset | C (settings: reset signs out first when the backup is on, then empties the device) |
| | Expired credential | B "renews a token past half its lifetime, and refuses an expired one" |
| Resilience | D1 or the Passport API failing | B "answers 503 when D1 fails or the stamp key is missing"; chat never calls the API (U "is never read on the chat path") |
| | Passport switched off | B "answers 503 without touching D1 while Passport or the service is stopped"; I "ignores the flags and issues nothing while Passport is stopped" |
| | Missing stamp key | I "issues nothing without a usable stamp key, logs the category once, and chat goes on" |
| | Hibernation | I "keeps the decision across hibernation: no stamp is lost or issued twice" |
| Regression | Full suite, WebKit E2E | `pnpm test`, `pnpm test:e2e`, `pnpm test:e2e:webkit` green on the PR's commit |
| | Chat cost | `tests/integration/workerd/cost.test.ts` (unchanged); I "cost and storage on the chat path": an awarded stamp adds no storage or alarm write, and nothing Passport-related stays in Coordinator storage |
| Privacy | Never-stored list | I (no country, stamp or match id in Coordinator storage after a chat); B "stores only the verified countries and the nickname"; D1 schema (`migrations/passport/0001_passport.sql`) has no column for anything on the list; log audits above |
| Accessibility | Keyboard, reduced motion, 320 px, every display language | `docs/accessibility.md` "POP Passport check" (axe in component tests and A in Chromium and WebKit) |
| Cost | Rows read / written and requests per action | B "cost per action"; numbers in `docs/operations.md` §5, compared with §12 |
| Documentation | This plan, threat model, operations, README, legal drafts and `docs/legal-review.md` | Updated in #144; `protocol.md`, `architecture.md`, `deployment.md` and `testing.md` already describe Passport (PASS-02 to PASS-04) and were checked against the code |

**Not verified, and not counted as done:** VoiceOver, TalkBack and NVDA; the Web Share sheet on real iOS and
Android devices; the clipboard on iOS Safari; translations other than Japanese (native-speaker review); real
Cloudflare behaviour (`request.cf.country` values, D1 latency, limits and billing, Time Travel), which needs a
deployed environment (operator); legal review of the policy texts (#31).

## 14. Issues, dependencies and order

| Plan ID | Issue | Depends on |
|---|---|---|
| PASS-01 Design POP Passport architecture and privacy model | #140 | — |
| PASS-02 GeoIP consent and passport stamp collection | #141 | #140 approved |
| PASS-03 D1 backup, synchronization and recovery phrase | #142 | #140 approved, #141 |
| PASS-04 POP Passport UI and social sharing | #143 | #140 approved, #141, #142 |
| PASS-05 Validate quality, security and documentation | #144 | #141, #142, #143 |

Milestone "POP Passport", all `priority:P2`. Order: #140 → #141 → #142 → #143 → #144. The collection screen of
#143 can start after #141 while #142 is in review; its backup section needs #142.

**Test plan.** Unit: country validation, stamp signing, phrase handling, merge, client stores. Workers
integration: the award matrix, hibernation, every API route with local D1, authorization, concurrency, deletion and
stale devices, D1 failure injection, log audit, the existing cost test. E2E: collect a stamp between two browsers,
back up and restore across browser contexts, accessibility checks in every display language. Details per issue.
