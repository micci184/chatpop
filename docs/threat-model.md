# chatpop threat model

Status: initial version (I-03), from plan §7.1 and §7.2. Updated by I-19–I-22 (rate limits and emergency stop: I-20) (security headers: docs/security-headers.md) and verified in I-24 (docs/operations.md).
Vulnerabilities are reported privately (SECURITY.md / GitHub Private Vulnerability Reporting), never in public issues.

## Assets

- Who is talking to whom (pairing) and the content of live conversations.
- Session tokens (cookie) and Turnstile tokens.
- Service availability and the operator's Cloudflare usage / cost.
- Explicit reports (I-21) and block records.

## Trust boundaries

- **Browser ↔ Worker.** Everything from the client is untrusted: HTTP bodies, headers, every WebSocket frame,
  `matchId`, `clientMsgId`, `text`, timing.
- **Worker ↔ Coordinator DO.** The Worker passes an already validated internal `sessionId`; the DO still validates
  every frame and authorizes every event against its own state.
- **Worker ↔ Turnstile Siteverify.** Trusted for the verification result only.

## Threats and mitigations

| Threat | Mitigation | Where |
|---|---|---|
| Cross-Site WebSocket Hijacking | Origin allow list on `/api/ws` and `POST /api/session`; `__Host-` prefixed `SameSite=Strict`, `HttpOnly`, `Secure` cookie (no subdomain can plant it); HMAC-signed session validated before upgrade; upgrade URL must be exactly `?v=<PROTOCOL_VERSION>`, no subprotocol accepted | protocol §2, I-06/I-07/I-22 |
| Cross-site session creation (login CSRF) | `POST` only, JSON content type, Origin check, Turnstile per session | protocol §2, I-19 |
| Sending to another pair | No client-supplied destination exists; the server routes by its pair index; `matchId` must equal the sender's current match | protocol §5, I-09 |
| Double match / race | Single Coordinator DO; synchronous state transitions without `await` in between; race rules defined; concurrency tests | ADR-001/003, I-08 |
| Targeted matching (colluders or a stalker timing their joins to meet a chosen person) | Partner chosen uniformly at random (CSPRNG) among eligible waiters, not by join order; no attributes used; blocked pairs excluded in both directions (I-21) | architecture.md "Matching", I-08/I-21 |
| Replay of stale events | `matchId` dies when a chat ends (`stale_match`); events checked against state (`invalid_state`) and session expiry; heartbeat cannot change state | protocol §5, §8 |
| Bots / spam | Turnstile Siteverify on session creation (one-time tokens, hostname + action checked, replay guard, fail closed; test keys refused in production builds); per-session frame, message, requeue-cooldown and connection limits in the DO (keyed by the internal session id, counted across reconnects and hibernation), not only per-location Worker limits; typing is throttled per match; `reportRate` per session plus a global report cap (I-21) | protocol §8, I-19/I-20 |
| Resource exhaustion | Per-session frame budget checked before decoding; `LIMITS.frameMaxBytes` checked before parsing; message length; `maxConnections` and per-session `connectRate` (`server_busy`); queue cap `LIMITS.queueMaxLength` (`queue_full`); queue and session expiry; repeated violations close with `4008` (`violationRate`); emergency stop (`EMERGENCY_STOP`, only changeable with deploy rights) | protocol §8/§9, `src/config/limits.ts`, I-20 |
| Error-reply flooding (stale `chat.typing` / `chat.send` or malformed frames sent only to make the server answer) | Non-fatal error replies capped per session (`errorReplyRate`); frames over the budget get one reply per window; every rejected event counts toward `4008` | protocol §6/§8, I-20 |
| Reaction flooding or harassment (POP Reactions) | One limit per session for every kind together: `reactionMinIntervalMs` (less `reactionIntervalToleranceMs` for jitter) and `reactionRate` (5 per 10 s), checked in the DO after the match check, keyed by `sessionId` and kept in the attachment / `LimitStore`, so reloads, tabs, reconnects and hibernation do not reset it; refusals count toward `4008`; the client draws at most `reactionMaxConcurrent` (3) at once and drops the rest; the receiver can hide received reactions | architecture.md "POP reactions", protocol §5/§8, #82–#85 |
| Reaction spoofing or tracking | `reaction` must be one of five fixed ids (no text, markup or URL); routed by the server's pair index like messages, refused outside the current match and after `chat.ended`; the partner gets a fresh server `reactionId`, never the sender's `clientReactionId`; no kind, id or count is stored or logged (only accepted times for the limit) | protocol §5, architecture.md "POP reactions", #82/#85 |
| XSS via chat text | Text is rendered as plain text only; no HTML/Markdown; CSP without `'unsafe-inline'`/`'unsafe-eval'`, scripts only from self and Turnstile, `object-src`/`base-uri 'none'` | protocol §3, I-15/I-22, docs/security-headers.md |
| Clickjacking / framing | `frame-ancestors 'none'` + `X-Frame-Options: DENY` on every response | docs/security-headers.md |
| Content sniffing, cross-origin embedding or window handles | `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy` and `-Opener-Policy: same-origin` | docs/security-headers.md |
| Downgrade to HTTP / caching of API responses | HSTS on the HTTPS origin; `Cache-Control: no-store` on every `/api` response | docs/security-headers.md |
| Text spoofing and invisible messages (bidi overrides such as RLO, control characters, separators, deprecated format characters, noncharacters, hidden ASCII in tag characters, messages made only of invisible characters, line-break flooding) | Rejected by `MessageTextSchema` / `findTextProblem` (visible-character requirement, line-break cap); bubbles use `dir="auto"` + `unicode-bidi: plaintext` | protocol §3 |
| Inconsistent state after hibernation | Attachments restored and validated; inconsistent connections are ended (`partner_disconnected`); the expiry alarm sweeps records whose socket is no longer live | ADR-003, I-07/I-12 |
| Multi-tab confusion / session sharing | One active connection per session, newest wins, old one closed with `session_replaced` | protocol §7 |
| Abuse of reporting | Reports allowed only for the current or last match of the reporting session (partner taken from server state); one per match; `LIMITS.reportRate` per session; storage bounded per reporting session and in total, replacing older reports rather than refusing new ones; minimal fields (no conversation, tokens or IPs); deleted after `LIMITS.reportTtlMs` by the expiry alarm; no HTTP path, readable only through the operator's Cloudflare account; operator review | architecture.md "Blocks and reports", I-21/I-33 |
| Report store as a target (pairing data, pseudonymous ids) | Holds only internal `sessionId`s, `matchId`, reason and times; nothing links a `sessionId` to a person, cookie or IP; bounded and time-limited; not reachable from any endpoint | architecture.md "Blocks and reports", I-21 |
| Re-pairing with a blocked partner | Blocks keyed by `sessionId` (not connection), checked in both directions inside the matching transition; stored in DO SQLite so they survive hibernation and reconnects | architecture.md "Blocks and reports", I-21 |
| Retaliation against blockers | The blocked side sees `partner_left`, indistinguishable from a normal leave | protocol §5 |
| Partner identification | No partner identifier, IP or session id is ever sent; `matchId` is random per chat; the partner's internal `sessionId` stays server-side. The one exception is POP Passport: with the partner's explicit consent (`shareCountry`, off by default, per join), a collecting side receives a stamp naming the partner's connection country, country granularity only, nothing else of `request.cf` and no IP | protocol §3, §5 "POP Passport" |
| Passport backup: reading, changing or deleting another person's backup (IDOR) | No route takes a Passport id and none is ever sent; a backup is found only from the device's sync token (256 bits, `__Host-` `HttpOnly` cookie) or the recovery phrase (130 bits), both stored only as SHA-256 | protocol §2 "Passport backup API", `tests/integration/workerd/passport-backup.test.ts`, PASS-03 |
| Passport backup: CSRF, replay, resurrection after deletion | Exact same-origin `Origin` on every changing request, cross-site `GET` refused, JSON bodies only, `SameSite=Strict`; merges are set unions (a replay changes nothing); a reissue revokes the old phrase and every other device; deletion removes the row and every token in one transaction, and devices that get `passport_signed_out` never re-create a backup by themselves | protocol §2, PASS-03 |
| Passport backup: guessing a phrase, mass creation, storage growth | 130-bit phrase, Turnstile (own action) on create and restore, one answer for every wrong phrase; device cap per backup, bounded row size, global cap, retention purge, 32 KiB bodies | operations.md §1 "POP Passport backup", PASS-03 |
| Passport backup: credential leakage, linking chat and Passport | Phrase shown once, never in `localStorage`, URLs, logs or error bodies; the token only in its cookie; hashes only in D1. The Passport cookie and the session cookie are never read by the same route, and D1 holds no session, match or partner id | ADR-009, `tests/unit/passport-backup.test.ts` |
| Stamp forgery or country claiming (POP Passport) | No client field carries a country: it comes only from `request.cf.country` at the upgrade, checked against the ISO 3166-1 dataset; stamps are HMAC-signed with a dedicated Worker secret (constant-time verification) and hold no identifier; the server decides awards once per match after both sides sent. Residual: stamps are bearer tokens (copyable between devices by their holder), and VPNs change the country; accepted because a stamp carries no value or ranking (pop-passport-plan §4, Q3) | protocol §5, `tests/integration/workerd/passport.test.ts`, PASS-02 |
| Limit evasion by reconnecting / opening tabs | Rate counters, violations and the requeue cooldown are keyed by `sessionId`, not by connection: carried to the replacing connection, and saved in DO storage between connections; connections per session are capped (`connectRate`) | architecture.md, I-20 |
| Reconnect storms during an emergency stop or overload | Upgrade rejections are sent as fatal `error` + 4xxx close (browsers hide handshake statuses); `GET /api/session` preflight returns 503 during a stop; no reconnect loops | protocol §2, §6 |
| Profile tampering (edited client sending an unknown country, a subdivision of another country, the removed conversation language, a nickname with markup or control characters) | `ProfileSchema` in the DO: region only from the fixed ISO 3166-1 list (+ `other`), subdivision only from the chosen country's ISO 3166-2 list, nickname length and character checks, strict objects (unknown fields refused); an invalid join is refused without queueing and counts as a violation; profiles are rendered as plain text | protocol §5, `tests/integration/workerd/profile.test.ts`, MATCH-01/GEO-02 |
| Profile or display language as tracking data | The profile is shown to the partner only in `match.found`, kept only while waiting (memory + attachment) and dropped at the match, cancel or timeout; never stored or logged. The display language is a matching hint only (`queue.join.locale` from a fixed list), never passed to the partner, and delays a match by at most `matchLocalePreferenceMs` | feature-expansion-plan §12, architecture.md "Matching", `profile.test.ts`, QA-01 |
| Presence tracking or traffic amplification through the online count | `GET /api/online` exposes only a total and its time: no list, id, profile, locale or region breakdown, no per-person state; no cookie read, no CORS, no parameters (any query is 400, so none bypasses the cache); edge-cached 30 s and reused 10 s in the Coordinator, so request floods do not reach it; only real, Turnstile-verified connections move the number. A total of 1 reveals that someone is connected (accepted, plan §6.4) | protocol §2, PRESENCE-01 |
| Translation endpoint used as a free translation proxy (TRANS-02) | `POST /api/translate` needs the same-origin `Origin`, a JSON body and a valid session cookie (Turnstile-gated); one text of chat size per call (8 KiB body); `TRANSLATION.perSessionPerMinute` per session and `TRANSLATION.dailyCap` for the whole service in the `TranslationBudget` DO; `TRANSLATION_STOP` and the emergency stop answer 503 before any work | protocol §2 "POST /api/translate", `tests/integration/workerd/translate.test.ts` |
| Denial of wallet through translation | The daily cap (3,000) keeps Workers AI inside the free daily allocation at the model's price; the cap is checked before the model call and counts accepted calls only; the client backs off after any refusal; without the operator-added `AI` binding the route does nothing | translation-plan.md §7, operations.md §1 "Stopping translation alone" |
| Translation without the sender's consent (modified client) | The sender's consent (`profile.allowTranslation`) is honoured by unmodified clients; the server cannot tell whose message a text is. Accepted: a modified client could translate received text anyway (as any user can copy it into a translator); the switch states consent, not a technical guarantee | translation-plan.md §4 |
| Mistranslation causing a misunderstanding or harm | Every translation is labelled "machine translated" in words with a one-tap original; reports and blocks concern the person and the original, never the translation; translation is never on unless both turned it on | translation-plan.md §8, TRANS-02 |
| Chat text leaking through translation (logs, gateway, storage) | Only the text and two language codes go to Workers AI, called directly (no AI Gateway, no logging); the Worker logs `{event, category}` only and stores nothing but the day's count; translations live in the reader's page memory only. Workers AI does not keep or train on inputs for standard inference (Cloudflare's statement, not verified here) | ADR-010, `tests/unit/log-audit.test.ts`, `translate.test.ts` |
| Leakage through logs / storage | No message bodies, tokens, cookies, secrets or raw IPs in logs, DO storage or attachments; every application log line is `{event, category}` with a fixed category (`errorCategory`), never a message, stack, request or header; error bodies carry codes only | ADR-002, I-22/I-24 |
| Version confusion | Strict schemas plus `v` on every frame and on the upgrade URL; mismatch is fatal | protocol §10 |
| Cost increase | Usage monitoring, application limits, Free plan as baseline; application limits are not a billing hard cap. Rate-limit state costs at most one storage row write per ended connection (none for refused attempts) | I-20/I-34 |

## Residual risks (accepted)

- **POP Passport (PASS-05, #144).** A partner who collects learns the connection country of someone who chose to
  share it (country only, after both sent, never which person it was afterwards); stamps are bearer tokens and can be
  copied between devices by their holder; the backup id is a lasting identifier and a nickname may hold a real
  name, so the policies never claim that no personal information is held; deleted backups stay restorable by the
  operator for the D1 Time Travel window; unused backups are purged lazily (on later creates and restores), so
  deletion after the retention period can be late; the recovery phrase is the only key, so a lost phrase cannot be
  recovered and a leaked one gives full access until it is reissued. Restore attempts are bounded by Turnstile and
  a 130-bit phrase rather than a per-client rate limit.
- Blocking is tied to anonymous sessions; clearing cookies or a new Turnstile pass evades it.
- Infrastructure providers may process IP addresses; chatpop does not claim absolute anonymity or end-to-end encryption.
- A user can copy or screenshot a conversation; "not stored" refers to chatpop's servers only.
- Reports reflect what the reporter submits; their authenticity is not overstated, and since no conversation text is
  stored the operator cannot verify a report's content.
- The previous partner is only a soft preference in matching (UI-08), not an exclusion: two sessions that both
  search again right after a chat meet again when nobody else is eligible. Only a block excludes a pair
  (architecture.md "Matching").
- "Next" (UI-08) skips the end screen, the post-chat path to report or block: both stay in the ⋯ menu during the
  chat, and a partner left with Next can no longer be reported or blocked (the next `queue.join` clears
  `lastMatchId`). Accepted by the operator (#113).
- A block is evaded by the blocked person starting a new session (new Turnstile pass, cleared cookies); a blocker
  with more than `LIMITS.blockMaxPerSession` blocks loses the oldest one.
- A single Coordinator DO is a throughput limit and a single point of failure (ADR-001).
- Block and report are only possible for the current or last match on the same connection. After a reload, reconnect
  or second tab (ADR-004/005) the previous partner can no longer be blocked or reported, because nothing about past
  matches is kept beyond the connection.
- `Strict-Transport-Security` has no `includeSubDomains` / `preload` until the operator decides for the production
  domain (I-32). The platform's own request logs (Workers observability) are outside the application's log rules
  and are reviewed with the deployment (operator follow-up, docs/operations.md §7; I-32/I-34).
- Rate limits are tied to anonymous sessions, like blocking, and chatpop deliberately keeps no IP-based state. Their
  effectiveness against determined automation therefore rests on Turnstile and on platform-level protections, which
  the operator configures with the deployment (docs/operations.md §7). Application limits are not a hard cap on the
  Cloudflare bill.
- The emergency stop takes effect through a configuration deploy; it is not instantaneous, and is operated only by
  someone with deploy rights (there is deliberately no HTTP switch).
- Default-ignorable and combining characters are still allowed next to visible text (needed for real scripts and
  emoji); zalgo-style stacking is bounded only by the code point limit.
