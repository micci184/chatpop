# chatpop translation of received messages — design (TRANS-01)

Status: **implemented** (TRANS-02, #166), from the design approved in TRANS-01 (#165, 2026-12-21, every question in
§12 answered with the recommended option). `docs/protocol.md`, `docs/architecture.md` (ADR-010), `docs/threat-model.md`
and `docs/operations.md` are now the source of truth; §14 lists where the implementation differs from this design.

People who speak different languages already meet (matching prefers the same display language for 10 s only,
MATCH-01). This lets a receiver read a partner's message in their own display language, if both of them agree.
Translation is opt-in on both sides, never stored, and shows the original on request.

## 1. Principles

- **Opt-in by both people, off by default.** The sender lets their messages be machine-translated; the receiver turns
  translation on. Without both, nothing is translated.
- **Received messages only.** No outgoing message, profile, nickname or UI text is translated (UI text is already
  localized).
- **Nothing stored, nothing logged.** No text, translation or language is written to storage, logs, analytics or a
  cache. Worker log lines stay `{ event, category }`.
- **Inside the browser or inside Cloudflare.** No external translation API, key or third-party processor.
- **The Coordinator Durable Object is untouched by translation traffic.** Matching and chat keep their current
  load; translation is a separate stateless request.
- **The original is always one tap away**, and a translation is always marked as machine-made.

## 2. Provider comparison

Figures were read on Cloudflare's and Chrome's official pages on 2026-12-21 (sources in §13). Re-read them before
implementing: prices, limits and model lists change.

| | On-device: Chrome Translator + Language Detector APIs | Workers AI `@cf/meta/m2m100-1.2b` | External APIs (DeepL, Google Cloud Translation, …) |
|---|---|---|---|
| Where text is processed | The receiver's device; nothing leaves it | Cloudflare (already processes every chat message in transit) | A third party outside Cloudflare |
| Availability | Desktop Chrome 138+ (Windows, macOS, Linux, ChromeOS); Chrome for Android 161+ on supported devices. Not Safari, Firefox or iOS. A language pack may need a one-time download | Every browser (server-side) | Every browser |
| Languages for our 8 (ja, en, ko, zh-Hans, zh-Hant, es, fr, th) | All 8 listed, including `zh-Hant` and `th`; support is per pair (`Translator.availability()`) | All 8 as languages; Chinese is a single `zh` (output tends to be Simplified, so `zh-Hant` readers may get Simplified text) | All 8 |
| Quality | Good for short chat lines (Chrome's own translation models) | Moderate (2020-era 1.2B multilingual NMT); weaker on slang and very short lines. **Not measured here** (§11) | Best |
| Language detection | Language Detector API on the same devices | None: the model takes `source_lang` (defaults to `en`); no detection model is listed in Workers AI | Built in |
| Cost | Free | $0.342 per million input tokens and $0.342 per million output tokens (31,050 neurons per million each way, $0.011 per 1,000 neurons); 10,000 neurons per day are free on every plan | Per character, with an API key and a separate bill |
| Latency | Local, after the language pack is present | One extra round trip to the Worker plus inference (estimated a few hundred ms; not measured) | One extra round trip to a third party |
| Scale and rate limits | None (each device) | 720 requests per minute per account for Translation models (Workers AI default); daily allocation resets 00:00 UTC | Per contract |
| Data retention and training | None (on device) | Cloudflare states it does not train on Workers AI customer content and, for standard inference, does not keep inputs or outputs after the response; operational metadata (sizes, token counts) only. Storage applies only with AI Gateway logging / caching, batch / async or our own storage, none of which we use | Third-party terms, keys to manage, a new processor in the privacy policy |
| Abuse surface | None on our side | Our endpoint could be used as a free translation proxy → caps (§7) | Same, plus a key that can leak |
| Degraded mode | Fall back to Workers AI, then to the original | Show the original | Show the original |

**Chosen: on-device where available, Workers AI otherwise; no external API.**

- On-device costs nothing, sends nothing and handles `zh-Hant` and `th` well, but reaches only Chromium on desktop
  and some Android devices.
- Workers AI keeps everyone else inside Cloudflare, which the privacy policy already names, with no key and a stated
  no-training, no-retention policy. Its quality is the main risk, so the UI always marks translations and keeps the
  original one tap away (§9), and the operator can switch the server path off (§7).
- External APIs add a processor outside Cloudflare, a secret and a bill; rejected.

### Cost estimate

Messages are capped at 500 code points (`LIMITS.messageMaxCodePoints`). Assume an average chat line of about
50 tokens in and 50 out (Japanese, Chinese, Korean and Thai use more tokens per character than English):

| | Tokens per translation | Cost per 1,000 translations | Neurons per 1,000 |
|---|---|---|---|
| Typical (estimate) | 50 in + 50 out | about $0.034 | about 3,100 |
| Worst case (500 code points, ~1.5 tokens each) | 750 in + 750 out | about $0.51 | about 46,600 |

- The free allocation (10,000 neurons per day) covers about **3,200 typical translations a day**, or about 210
  worst-case ones.
- Translations done on the device cost nothing and are not counted.
- **Proposed monthly cap: the free allocation, i.e. a global daily cap of 3,000 server translations (§7), so the
  expected cost is $0.** If the operator raises it, every extra 1,000 translations a day cost about $1 a month
  typical and about $15 a month worst case (30 days).

## 3. Language detection and "already in my language"

The model needs a source language, and nothing may tell the receiver the sender's display language (MATCH-01 keeps
`locale` on the server and never sends it to the partner). So the **receiver's client** detects the language of the
text it already received:

1. Where the Language Detector API is available, use it (with its confidence).
2. Otherwise a small built-in script check (no dependency): Hangul → `ko`; Hiragana / Katakana → `ja`; Thai → `th`;
   Han only → `zh` (Simplified vs Traditional by a short list of characters that differ); Latin → `en`, `es` or
   `fr` by a few common words and accented letters, else "unknown".
3. If the detected language equals the receiver's display language (`zh-Hans` and `zh-Hant` count as different),
   **do not translate**: no request, no marker.
4. If it is "unknown" or a language outside the 8, translate with `source_lang` left to the model's default only on
   the device path; on the server path send nothing and show "Can't translate this message".

The detected language is never sent to the partner and never stored. It goes to our endpoint only as the model's
`source_lang`.

## 4. Consent from both sides

| Who | Setting (default off) | Effect | When it applies |
|---|---|---|---|
| Sender | "Let my messages be machine-translated for my partner" | `queue.join` carries `translation: { allow: true }` | From the next match (sent with the join, like the POP Passport flags) |
| Receiver | "Translate messages I receive into <display language>" | The client translates messages from a partner who allowed it | Immediately; turning it off hides translations |

- The server passes the sender's flag to the partner as one boolean: `match.found{ partnerTranslation: boolean }`.
  Nothing else about the sender's settings or language is sent.
- If the partner did not allow it, the receiver sees "Your partner hasn't allowed translation" once, and no
  translate control.
- The sender is not told whether the receiver translates. They agreed that it may happen.
- Changing the sender setting mid-chat does not change the current chat (the partner already has the flag).
- **Enforcement is client-side.** The endpoint (§5) does not know which chat a text came from, because it must not
  call the Coordinator. A modified client could translate without the sender's consent. It could also paste the
  text into any translator, so the flag is a courtesy and policy control, not a security boundary. The threat
  model must say so.

## 5. Data path

```mermaid
sequenceDiagram
  participant R as Receiver's browser
  participant W as Worker (/api/translate)
  participant AI as Workers AI
  R->>R: message received over the existing WebSocket
  R->>R: both consented? language detected ≠ display language?
  alt on-device available
    R->>R: Translator API (nothing leaves the device)
  else server path
    R->>W: POST {text, source, target} with the session cookie
    W->>W: Origin, session, kill switch, size, per-session rate, daily cap
    W->>AI: env.AI.run(m2m100, {text, source_lang, target_lang}) — no AI Gateway
    AI-->>W: translation
    W-->>R: {translation}, Cache-Control: no-store
  end
```

`POST /api/translate`:

- **Request:** strict Zod `{ text, source, target }`.
  - `text` is 1–`messageMaxCodePoints` code points with at most `messageMaxLineBreaks` line breaks, so it is no
    longer than a message.
  - `source` and `target` are among the 8 display languages; Chinese maps to `zh` for the model.
  - `source` ≠ `target`.
- **Checks, in order:**
  - same-origin `Origin` and a JSON content type;
  - a valid signed session cookie (the one `/api/ws` uses; no new credential);
  - `EMERGENCY_STOP` and `TRANSLATION_STOP` off;
  - size;
  - the per-session rate;
  - the global daily cap.
- **Response:**
  - `200 { translation }` with `Cache-Control: no-store` and the API security headers;
  - errors are codes only: `translation_off`, `rate_limited`, `daily_cap`, `invalid_request`, `unavailable`.
- **Never:** store or cache the text or the translation, log them, send them to AI Gateway, or touch the Coordinator
  DO. The log line is `{ event: "translate", category }` with a fixed category, and only on failures.
- **Protocol and API changes for TRANS-02:**
  - `PROTOCOL_VERSION` 11 → 12, for `queue.join{translation?: {allow}}` and `match.found{partnerTranslation}`;
  - the new route `/api/translate`, under the existing `/api/*` Worker routing;
  - a Workers AI binding `AI`, and one new `vars` entry, `TRANSLATION_STOP`;
  - if §7 option A is chosen, one small Durable Object class with its migration.

## 6. On-device path details

- Use the Translator only when `Translator.availability({ sourceLanguage, targetLanguage })` is `available`. If it
  is `downloadable`, download only after the receiver turns translation on, which is a user gesture. The download
  happens in the browser, from Chrome's own servers, not ours.
- If creating or running the translator throws, fall back to the server path (if it is on), then to the original.

## 7. Cost and abuse controls

| Control | Proposed value | Where it lives |
|---|---|---|
| Size | One message: ≤ 500 code points, ≤ 20 line breaks | Request schema |
| Per session | 30 translations per minute | Workers **Rate Limiting** binding keyed by a hash of the session id (no storage of ours; its periods are 10 s or 60 s, so it cannot hold a daily count). A session lasts at most its cookie's lifetime, and the global cap bounds the day |
| Global daily cap | 3,000 server translations per UTC day (the free allocation, §2) | See options below |
| Kill switch | `TRANSLATION_STOP` = `on` / `off` (default `off`); `EMERGENCY_STOP` also stops it | `wrangler.jsonc` `vars`, like `PASSPORT_STOP` |
| Degraded mode | Any failure or cap → the original stays shown with "Translation isn't available right now"; no retry loop (one retry after 30 s at most) | Client |

Where the global daily counter lives (the issue asks for no new storage if possible):

- **A (recommended): a tiny `TranslationBudget` Durable Object.** It is a single instance holding one number per
  UTC day in memory and in its own storage. It holds no text, language or session, and old days are deleted. It
  is exact and cheap, but it is a new class and a migration.
- **B: AI Gateway rate limiting, with logging and caching turned off.** It needs no code storage, but it adds a
  gateway resource and its own configuration. Its windows are short rather than daily, and any misconfiguration
  of logging would store chat text.
- **C: no counter; rely on the account's daily allocation.** On the Workers Free plan, requests beyond 10,000
  neurons fail by themselves. On Paid they are billed with no cap, so it is unsafe there.

## 8. Privacy, legal and what the partner learns

- **Privacy policy (coordinate with #31), new paragraph:**
  - Machine translation is optional and off by default. It happens only when the sender allowed it and the
    receiver turned it on.
  - On supported browsers it runs on the device and nothing is sent anywhere.
  - Otherwise the received message's text, its detected language and the receiver's display language are sent to
    Cloudflare Workers AI, which translates it and keeps neither the text nor the translation. Cloudflare states
    it does not use them for training.
  - chatpop stores and logs neither.
  - Add Workers AI to the list of Cloudflare services.
  - The operator decides whether the "foreign third party" analysis (already open in `docs/legal-review.md`)
    covers it.
- **Consent texts:** the two switch labels in §4, with a one-line explanation each, and in all 8 languages.
- **The partner learns** one boolean, whether the other person allows translation. They learn neither their
  language, nor whether translation is used.
- **Threat model rows to add:**
  - the endpoint used as a free translation proxy (session cookie, rate, daily cap, kill switch);
  - denial of wallet (the daily cap and the free allocation);
  - translation without consent by a modified client (accepted, §4);
  - mistranslation causing a misunderstanding or harm (marker and original, reports concern the original);
  - text leaking into logs or AI Gateway (no gateway, a log audit test).
- **Reports and blocks** are unchanged. A report concerns the person, and no text is stored.

## 9. UI sketch

- **Settings:** one "Translation" section with the two switches of §4. It is reachable from the top page (under the
  profile, closed by default) and from the chat menu (the receiver switch only; the sender switch says "from your
  next chat").
- **Per message (receiver on, partner allowed):** the partner bubble shows the translation with a small "Machine
  translated" marker and an "Original" toggle (44 px). The toggle switches that one bubble between original and
  translation (`aria-pressed`). Screen readers get the shown text and the marker.
- Messages in the receiver's language show no marker. Failures show the original with "Translation isn't
  available right now".
- Acid Green tokens only; the marker uses `muted` text, and there is no new color.
- Screenshots at 320 / 375 / 390 / 768 / 1440 px come with TRANS-02.

## 10. Requirements for TRANS-02

- **Privacy:**
  - the §1 rules;
  - `tests/unit/log-audit.test.ts` covers the new route;
  - a test asserts the endpoint never calls the Coordinator and has no storage;
  - `no-store` on responses;
  - no AI Gateway.
- **Security:**
  - Origin and session checks like `POST /api/session`;
  - strict schemas and the protocol bump;
  - caps tested at their limits;
  - the kill switch is tested;
  - `pnpm check:deploy` knows `TRANSLATION_STOP`;
  - CSP is unchanged (same-origin `connect-src`; Chrome's APIs are not network requests from the page).
- **Accessibility:**
  - the toggle and the marker are announced;
  - translations do not move focus or the scroll position;
  - Reduced Motion is respected;
  - 44 px targets;
  - axe;
  - every string exists in all 8 languages.
- **Tests:**
  - the detection heuristic, including the "same language → skip" rule;
  - consent combinations;
  - the endpoint's checks and error codes, with a mocked `AI` binding;
  - degraded mode;
  - E2E with a stubbed translator.
  - Real Workers AI quality and latency are a manual spot check with sample sentences (never real chat text),
    recorded without account or environment identifiers.

## 11. Not verified

- m2m100 quality and latency for our 8 languages (especially `th`, and `zh-Hant`, for which it outputs `zh`): no
  account call was made for this design.
- The Translator and Language Detector APIs on real Android devices.
- Token counts per message (the estimate in §2 is an assumption).

## 12. Operator decisions (2026-12-21, #165)

The operator approved the design and chose the recommended option for every question:

| # | Question | Decision |
|---|---|---|
| 1 | Direction | On-device first, Workers AI otherwise, no external API |
| 2 | Global daily cap | 3,000 server translations per UTC day, within the free allocation (expected cost $0) |
| 3 | Where the daily counter lives | Option A: a tiny `TranslationBudget` Durable Object holding one number per day (no text, language or session) |
| 4 | Receiver mode | Translate automatically while the receiver's switch is on; the "Original" toggle per message |
| 5 | Sender consent for on-device translation | Required: one rule for both paths |
| 6 | `zh-Hant` on the server path | Accepted, with a note that the server translation may be in Simplified Chinese |
| 7 | Privacy policy | The §8 wording, reviewed in the legal review (#31) before translation is published |

## 14. Implementation notes (TRANS-02)

Where the implementation differs from the design above, and why:

- **Consent on the wire.** The sender's consent is `profile.allowTranslation: true` (protocol v12), handed over in
  `match.found{partner}` with the rest of the profile, instead of `queue.join{translation}` and
  `match.found{partnerTranslation}` (§5). The profile already has the right lifetime (kept only while waiting, never
  stored) and the right direction (one side's choice, shown to the other), so no new attachment field or version is
  needed in the Coordinator.
- **Per-session rate.** Counted in the `TranslationBudget` Durable Object's memory, next to the daily count, instead of
  a Rate Limiting binding (§7). One object answers both checks in one call; losing its memory only resets a minute's
  window. The daily count is kept in storage, so it survives restarts and deploys.
- **On-device only when ready.** Chrome's Translator is used only when the language pair is already `available`; the
  page never starts a language-pack download (§6), so a first message is never held back by one.
- **Unclear language.** A message whose language the client cannot tell (a short "ok", emoji, a single Han character)
  is left as it is, with no note, like one already in the reader's language (§3).
- **Workers AI binding.** Not in the committed `wrangler.jsonc` (the test runner would need a Cloudflare login); adding
  it is the operator's approved step (docs/deployment.md, operator setup step 7). Until then the server path answers
  `503` and only on-device translation works.
- **Original toggle.** One button whose name says what it shows next ("Show original" / "Show translation"), instead
  of an `aria-pressed` toggle (§9): a pressed "Show original" next to an "Original" marker read as a contradiction.
- **Settings.** Both switches live behind a "Translation" row on the top page (a dialog), and the receiver's switch is
  also in the chat menu, where it tells the reader when the partner has not allowed translation.

## 13. Sources (read 2026-12-21)

- Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- `m2m100-1.2b` model page: https://developers.cloudflare.com/workers-ai/models/m2m100-1.2b/
- Workers AI limits: https://developers.cloudflare.com/workers-ai/platform/limits/
- Workers AI data usage: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Chrome Translator API: https://developer.chrome.com/docs/ai/translator-api
- Chrome Language Detector API: https://developer.chrome.com/docs/ai/language-detection
