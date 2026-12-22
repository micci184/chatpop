# Service policies: draft status and operator review (I-31)

The terms of use (`/terms`), the privacy policy (`/privacy`) and the contact page (`/contact`) are **drafts** written
for the operator's legal review. They are in Japanese, the service language, and live as plain-text data in
`src/client/features/legal/content.ts` (rendered by `src/client/pages/LegalPage.tsx`, never as HTML).

- **Facts:** every factual statement describes what the code does, and is listed with its source below. Numbers
  (session lifetime, report retention, block cap, report reasons) are read from `LIMITS` and the protocol enums, so
  they cannot drift from the server. Durations are written exactly (`formatDuration`: `24時間`, `1時間30分`, `30日`),
  never rounded.
- **Decisions:** nothing in the drafts is a legal judgment. Legal judgments and operator-specific items are
  placeholders (`operatorTodo(key, …)`). They render visibly as "【運営者が決定: …】", and any page that still has
  one shows a draft notice at the top. The drafts do not state that the service complies with any law. That
  conclusion, and the administrative confirmations in the issue (Telecommunications Business Act, the act
  regulating online dating sites ("出会い系サイト規制法"), and others), are the operator's to make.
- **Tests:** `tests/unit/client/legal.test.tsx` checks the following.
  - The placeholder keys below equal the ones in the content.
  - The numbers and the cookie name match the code.
  - The pages render as plain text.
  - The draft notice disappears only when no placeholder is left.
  - No sentence claims legal compliance.

Do not record contact details, personal names or the content of exchanges with authorities in this public
repository. Record only conclusions (for example "notification filed: yes/no").

## Operator decisions (`TODO(operator)`)

The contact page is also shown translated in the other display languages (docs/i18n.md); a decision filled in
here is filled in each translation too. The terms and the privacy policy stay Japanese.

Each key appears in the pages listed. Resolve a key by replacing its `operatorTodo(...)` with the final text, in
every page that uses it.

| Key | Pages | What to decide or supply |
|---|---|---|
| `operator-name` | terms, privacy, contact | Operator name (including whether a personal name is shown) |
| `effective-date` | terms, privacy, contact | Date of enactment / last revision |
| `nonprofit-status` | terms | How the nonprofit operation is funded, and confirmation that "no ads, payments, donations or affiliates" is accurate |
| `age-policy` | terms | Minimum age, policy on minors (including parental consent), and any age-verification method (per legal advice). Age is never collected or used for matching today |
| `prohibited-additions` | terms | Prohibited acts to add or change after the legal checks (e.g. wording required if the online dating act applies) |
| `moderation-policy` | terms | What happens after a report: review frequency, measures, when to consult authorities (with I-33) |
| `termination-notice` | terms | How and when the end of the service is announced |
| `liability` | terms | Scope of the operator's liability and disclaimers (relation to the Consumer Contract Act and other laws) |
| `terms-change-procedure` | terms | How changes to the terms are announced and when they take effect |
| `governing-law` | terms | Governing law and competent court |
| `passport-termination` | terms | How and when the end of POP Passport is announced, and how long backups are kept before they are deleted |
| `access-holders` | privacy | Who may read reports and blocks (Cloudflare account members with Durable Object access), and how access is managed |
| `platform-logs` | privacy | Which request fields Workers observability (enabled in `wrangler.jsonc`) records and for how long; whether to keep it on (also I-32 / I-34) |
| `workers-ai` | privacy | Before Workers AI serves users (translation fallback, TRANS-02): check Cloudflare's statement that inputs are neither kept nor used for training, and whether the `cross-border` decision covers it |
| `third-party-links` | privacy | Check the referenced Cloudflare policies and that the links are current |
| `cross-border` | privacy | Whether sending data to Cloudflare (US) is a "provision to a third party in a foreign country" or entrustment under the Act on the Protection of Personal Information, and what must be stated |
| `telecom-business-act` | privacy | Result of the administrative check on the Telecommunications Business Act and other laws, and any notification or statement required |
| `data-requests` | privacy | Policy and channel for disclosure / correction / deletion requests (including whether the act applies to the data held) |
| `minors-protection` | privacy | Measures to protect minors, consistent with `age-policy` |
| `time-travel-window` | privacy | The D1 Time Travel window of the plan in use (Workers Free 7 days, Workers Paid 30 days), during which deleted POP Passport backups can still be restored by the operator |
| `privacy-change-procedure` | privacy | How changes to the privacy policy are announced |
| `contact-channel` | contact | The contact channel (address or form). Not a personal address in this repository |
| `contact-response` | contact | Whether and when inquiries are answered; how long inquiries are kept |
| `security-contact` | contact | Where vulnerabilities are reported privately (SECURITY.md / GitHub Private Vulnerability Reporting, I-29) |

Also decided with `age-policy`: the landing page's notice and consent wording (`src/client/features/landing/copy.ts`),
which may need to change with it.

## Administrative checks (operator only)

The issue asks the operator to confirm with the competent authorities whether the following apply, and to complete
any required procedure. Claude Code does not and cannot conclude this. Record only the conclusion here:

| Check | Conclusion | Procedure done |
|---|---|---|
| Telecommunications Business Act (電気通信事業法), e.g. notification as a telecommunications business, secrecy of communications | TODO(operator) | TODO(operator) |
| Act on Regulation of Soliciting Children by Using Opposite Sex Introducing Service on Internet (出会い系サイト規制法) | TODO(operator) | TODO(operator) |
| Act on the Protection of Personal Information (個人情報保護法): status of session ids, reports, platform logs; cross-border transfer | TODO(operator) | TODO(operator) |
| Other laws the operator's advisers identify | TODO(operator) | TODO(operator) |

## Factual statements and their sources

| Statement in the drafts | Source |
|---|---|
| Message bodies are relayed in memory only, never stored or logged; the operator has no way to read them | ADR-002, architecture.md "Server-side state", operations.md §4 (lifecycle and log audits) |
| Typing state is relayed, never stored | protocol.md §5 (`chat.typing`) |
| The optional profile (nickname, age group, country / region, subdivision) is self-reported, held only while waiting, handed to the partner once, never stored or logged; no location or IP inference | protocol.md §5 "Profile", docs/geo-data.md (GEO-02) |
| The display language is sent while searching as a matching hint, never to the partner, never stored or logged; only a manual choice is kept in `localStorage` | protocol.md §5 "Profile" (`locale`, MATCH-01), client-state.md "Privacy" (I18N-01) |
| No name, e-mail, phone, age or gender is collected; age is not used for matching | UI (no such inputs), plan §7.2 / issue scope |
| The application stores or logs no IP address or user agent | operations.md §4 (lifecycle audit with IP / UA markers), ADR-008 (`remoteip` not sent) |
| One cookie, `__Host-chatpop_session`: random id, expiry, HMAC tag, HttpOnly; valid `LIMITS.sessionTtlMs`. The server stores neither the cookie nor a list of sessions, but the internal id is the key of the limit, block and report records | ADR-007, `src/server/session/cookie.ts`, architecture.md "Server-side state" |
| Per-connection state (state, partner and match ids) is held during the connection only | architecture.md "Connection attachment" |
| Rate-limit state (counters, times, requeue cooldown): in the connection's attachment while connected; saved to `session_limits` when a connection ends while it still limits something, for the session's next connection; purged at `purge_at`, at the latest at session expiry | architecture.md "Server-side state" and "Connection attachment" (`session_limits`) |
| Blocks: both internal ids and time, kept until the blocker's session expires, at most `LIMITS.blockMaxPerSession` per session, the oldest replaced beyond that | architecture.md "Blocks and reports" |
| Reports: random report id, reason, match id, both internal ids, creation and deletion time; no text or IP; deleted after `LIMITS.reportTtlMs`; bounded, oldest replaced | architecture.md "Blocks and reports" |
| Records sharing an internal id can be linked for as long as they are kept (reports: up to `LIMITS.reportTtlMs`) | follows from the tables above |
| Reports and blocks have no UI or API; only Cloudflare account members with access can read them | architecture.md "Operator access" |
| Infrastructure is Cloudflare (Workers, Durable Objects); platform logs are enabled and may contain request metadata such as IPs | `wrangler.jsonc` (`observability`), operations.md §4, threat-model.md residual risks |
| Turnstile runs Cloudflare's challenge in the browser; the server sends no client IP to Siteverify | ADR-008 |
| No ads, analytics or social widgets; fonts and images are self-hosted | CSP in docs/security-headers.md (`'self'` plus Turnstile only) |
| HTTPS, not end-to-end encrypted | threat-model.md residual risks |
| The service can be stopped without notice; ongoing chats end | operations.md §1 (emergency stop) |
| Blocking is per anonymous session and can be evaded | threat-model.md residual risks, plan §7.2 |
| Reports are not verified, and outcomes are not reported back to the reporter | architecture.md "Blocks and reports", report dialog copy |
| POP Passport is optional; both switches are off by default and chat works with them off | pop-passport-plan §2–§3, `src/client/features/passport/store.ts` |
| The connection country comes from the network (`request.cf.country`), is held only while connected, never stored or logged, and goes to the partner only as a stamp when the partner collects, both opted in per join, after both sides sent | pop-passport-plan §3–§4, protocol.md §5, `tests/integration/workerd/passport.test.ts` |
| A stamp holds only a country code, issue time and signature; nothing records which chat or partner it came from; stamps have no value | pop-passport-plan §4, `src/server/passport/stamp.ts` |
| On-device Passport data stays in `localStorage` and is sent nowhere unless the backup is on; "Reset this device" removes it | client-state.md "Privacy" |
| Translation keeps only its two switches in `localStorage`; the consent goes to the partner as one boolean with the profile; translations are never stored | client-state.md "Privacy", translation-plan.md §8 (TRANS-02) |
| The color theme keeps only the chosen theme in `localStorage` and sends nothing | client-state.md "Privacy", `tests/unit/client/theme.test.ts` (THEME-01) |
| The install hint keeps only that it was dismissed (`chatpop.installHint`, `localStorage`) and sends nothing; wording approved by the operator in #194 | `src/client/features/install/installPrompt.ts`, `tests/unit/client/browser-storage.test.ts` (CLEAN-11) |
| The top-page form (nickname, age group, country / region) is kept in `sessionStorage` (`chatpop.landingDraft`) only while the visitor follows the POP Passport link, removed once read back or when the tab closes, and sent nowhere; wording approved by the operator in #194 | `src/client/features/landing/draft.ts`, `tests/unit/client/browser-storage.test.ts` (CLEAN-11) |
| Every Web Storage key is listed in `BROWSER_STORAGE` and must have its item in the privacy draft | `src/client/lib/browserStorage.ts`, `tests/unit/client/browser-storage.test.ts` (CLEAN-11) |
| Match alerts keep only two switches in `localStorage`; the sound and the notification are made on the device, send nothing, and never show anything about the partner | client-state.md "Privacy", `tests/unit/client/match-alerts.test.tsx` (NOTIFY-01) |
| The backup (opt-in) stores a random id, countries, the optional nickname, created / updated / last-active times, SHA-256 hashes of the phrase and sync tokens and their expiry; nothing links it to a chat session, match, partner or IP | `migrations/passport/0001_passport.sql`, pop-passport-plan §5.2 and §11 |
| `__Host-chatpop_passport` (HttpOnly) only once a backup is on; valid `PASSPORT.backup.syncTokenTtlMs`, renewed while used; at most `PASSPORT.backup.maxDevices` devices | pop-passport-plan §6, `src/server/passport/cookie.ts`, `src/config/passport.ts` |
| A backup is deleted by its user at any time, or when unused for `PASSPORT.backup.retentionMs`; deletion revokes every device | pop-passport-plan §11, `tests/integration/workerd/passport-backup.test.ts` |
| D1 Time Travel keeps deleted backups restorable by the operator for its window; used for disaster recovery only | pop-passport-plan §11, Cloudflare D1 documentation |
| Turnstile also runs when a backup is turned on and when one is restored | protocol.md "Passport backup API" |

When any of these behaviours changes, update the drafts and this table in the same pull request.

## Before public launch

The pages must not be published as final while any placeholder remains: the draft notice is visible until then.
Publishing the final texts, and the go-live decision, belong to the operator (I-35).

Also part of the gate (I-29): GitHub Private Vulnerability Reporting stays enabled on the repository (the operator
enabled it on 2026-12-12), because `SECURITY.md` names it as the only way to report a vulnerability; and the operator
publishes the private contact for conduct reports that `CODE_OF_CONDUCT.md` announces.
