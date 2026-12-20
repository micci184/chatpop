<p align="center">
  <img src="public/assets/logo.svg" alt="chatpop" width="240">
</p>

<p align="center"><strong>No names. Just vibes.</strong></p>

<p align="center">English | <a href="README.ja.md">日本語</a></p>

# chatpop

chatpop is an anonymous one-to-one random text chat that runs entirely on Cloudflare: Workers and Hono for the API,
a SQLite-backed Durable Object with WebSocket Hibernation for matching and relay, and a React / TypeScript / Vite
client. It is free, ad-free and nonprofit, and the code is open source (MIT) as a starter kit you can rebrand and
deploy to your own Cloudflare account, with Agent Skills that guide each step.

> **Status:** in development. There is no public chatpop service yet, and nothing in this repository has been
> deployed to a real Cloudflare environment. Opening a service to the public happens only after the legal, safety
> and operational gates in [docs/implementation-plan.md](docs/implementation-plan.md) (§14) and the operator's
> explicit approval. The demo GIF is added with the first release.

## Features

- Random 1:1 matching through a single server-side queue; the server decides every pairing and every delivery. A "Next" button ends the chat and finds someone new.
- The top screen shows how many people are online (a total only; nothing per person).
- Optional opening hours: a daily window (always open by default). Outside it no new search is accepted and the top screen shows when the service opens.
- Text chat with typing indicator, end of chat, requeue, and a "partner left" notice.
- POP Reactions: five one-tap reactions (Good, Heart, Laugh, Celebrate, POP) that float up briefly on both screens; rate-limited per session, never stored, can be hidden, and reduced to a fade under Reduced Motion.
- POP Passport (optional, off by default): collect a stamp for the connection country of the people you talk with, when they choose to share it. Stamps stay on the device; an opt-in backup with a recovery phrase moves them to another device; a share image is drawn in the browser.
- Block (the pair is not matched again) and report (an explicit, time-limited record for the operator).
- Anonymous sessions: no account. An optional nickname, age group, country / region (searchable, with flags) and state / province are shown to the partner and never stored. Matching is random, with a light preference for someone using the same display language that never makes anyone wait more than 10 s longer. A Cloudflare Turnstile check starts each session.
- Display language: Japanese, English, Korean, Simplified Chinese, Traditional Chinese, Spanish, French or Thai, switchable on the top screen (translations other than Japanese are not yet reviewed by native speakers, see [docs/i18n.md](docs/i18n.md)).
- Share chatpop: a share action on the top screen (system share sheet, a plain "Post on X" link, copy link) that shares only the service URL and the brand's tagline; no SDK or tracking. Link previews (Open Graph / Twitter card) come from the brand settings.
- Themes: Acid Green by default; Dark, Sand, Mist or "match this device" can be chosen on the top page or in the chat menu, kept on this device only.
- Topic ideas: an optional light-bulb button in the empty message box suggests a light conversation starter; it goes into the box and is sent only if you send it.
- Leaving with a goodbye: the end-chat dialog can send a short, fixed goodbye before the chat ends; the partner reads it on their end screen.
- Match alerts (optional, off by default): a short sound and, on desktop browsers while the page is in the background, a notification when a partner is found. The notification never shows anything about the partner; nothing is sent anywhere.
- Translation (optional, off by default, both people must agree): a receiver can read a partner's messages machine-translated into their display language, marked as such with the original one tap away. It runs in the browser where Chrome can translate on the device, and otherwise through Cloudflare Workers AI, which the operator turns on (nothing is stored or logged; a daily cap and its own stop switch).
- Add to Home Screen: a web app manifest with the brand's icons opens chatpop as a standalone app; the top screen offers an install button (Chromium) or the Share → Add to Home Screen steps (iPhone / iPad Safari). No Service Worker and no offline cache.
- Message bodies are relayed, never stored, and never written to logs.
- Rate limits, connection caps and an emergency stop for the operator.
- Acid Green UI: off-white and charcoal with one lime accent; mobile first, keyboard and screen-reader accessible, reduced-motion aware, checked against WCAG 2.2 AA in a real browser.

## What chatpop does not promise

- **No absolute anonymity and no end-to-end encryption.** Messages travel over HTTPS / WSS and are relayed by the
  server in plain text in memory. Infrastructure providers (Cloudflare) process connection data such as IP
  addresses, and the platform's own request logs are outside the application's control.
- **A Passport country is approximate.** It is the country of the partner's network connection (VPNs and travel
  change it), not a nationality or residence, and stamps carry no value.
- **Blocking is per anonymous session.** Someone who clears cookies and starts a new session is not recognized.
- **Reports are records, not verdicts.** A report keeps only a reason and pseudonymous session ids, for a limited
  time, for the operator; it is not proof of anything, and no message text is attached.
- **Open source does not exempt anyone from operator duties.** If you run chatpop (or a fork) for the public, you
  are its operator: you are responsible for checking the laws that apply to you, any required notifications,
  age policy, safety measures, moderation and the terms and privacy policy. The drafts in this repository are not
  legal advice; see [docs/legal-review.md](docs/legal-review.md) for what is still open.

## Quick start (local)

Requirements: Node.js >= 22.19 (see `.nvmrc`), pnpm 11 through Corepack (the exact version is pinned in
`package.json`), Git and OpenSSL.

```bash
corepack enable
pnpm install --frozen-lockfile
cp .dev.vars.example .dev.vars
```

Set `SESSION_SECRET` and `PASSPORT_STAMP_SECRET` in `.dev.vars` to two different random values of at least 32
characters (for example the output of `openssl rand -base64 32`; without `PASSPORT_STAMP_SECRET` chat works but POP
Passport issues no stamp). `.dev.vars` is git-ignored; never commit it. `TURNSTILE_SECRET_KEY` is already set to
Cloudflare's public test key, which only works locally. Then:

```bash
pnpm dev
```

`pnpm dev` first brings the local database of the optional POP Passport backup up to date (a SQLite file under
`.wrangler/`, never a Cloudflare database; nothing happens when it already is).

Open `http://localhost:5173` (use `localhost`), accept the terms and start. To see a match, start a second,
separate browser session (a private window or another browser) as well. The step-by-step guide, including how to
check values without printing them, is the `setup` skill: [.claude/skills/setup/SKILL.md](.claude/skills/setup/SKILL.md).

## Checks

| Task | Command |
|---|---|
| Lint / format check | `pnpm lint` / `pnpm format:check` |
| Type check | `pnpm typecheck` |
| Unit, component and Workers integration tests | `pnpm test` |
| End-to-end tests (once: `pnpm exec playwright install chromium`) | `pnpm test:e2e` |
| The same end-to-end tests in WebKit, Safari's engine (opt-in; once: `pnpm exec playwright install webkit`) | `pnpm test:e2e:webkit` |
| Deployment config check (no values printed) | `pnpm check:deploy` |
| Build | `pnpm build` |

CI runs all of them on every pull request. What each suite covers: [docs/testing.md](docs/testing.md).

## Customize, deploy and operate

- **Rebrand** (name, copy, logo, colors, limits) through validated settings:
  [docs/customization.md](docs/customization.md) and the `customize` skill. If you run your own public instance,
  use your own name and logo.
- **Deploy** to your own Cloudflare account (Workers Free plan, SQLite-backed Durable Objects):
  [docs/deployment.md](docs/deployment.md) and the `deploy` skill. Every deploy, secret change and rollback needs
  your explicit approval; deployments start with the emergency stop on.
- **Operate**: emergency stop, limits and their rationale, privacy validation: [docs/operations.md](docs/operations.md).
- **Service policies**: the terms, privacy policy and contact page are drafts awaiting the operator's legal review:
  [docs/legal-review.md](docs/legal-review.md).

## Documentation

| Topic | Document |
|---|---|
| Architecture and design decisions | [docs/architecture.md](docs/architecture.md) |
| Wire protocol (HTTP and WebSocket) | [docs/protocol.md](docs/protocol.md) |
| Threat model | [docs/threat-model.md](docs/threat-model.md) |
| Security headers | [docs/security-headers.md](docs/security-headers.md) |
| Accessibility | [docs/accessibility.md](docs/accessibility.md) |
| Design guidelines and tokens | [docs/design-guidelines.md](docs/design-guidelines.md), [docs/design-tokens.md](docs/design-tokens.md) |
| Display languages and translations | [docs/i18n.md](docs/i18n.md) |
| Country and subdivision data | [docs/geo-data.md](docs/geo-data.md) |
| Feature plans: profiles, regions, languages, online count and Next; POP Reactions (Japanese) | [docs/feature-expansion-plan.md](docs/feature-expansion-plan.md), [docs/pop-reactions-plan.md](docs/pop-reactions-plan.md) |
| POP Passport plan, decisions and verification | [docs/pop-passport-plan.md](docs/pop-passport-plan.md) |
| Translation of received messages (design, decisions, implementation notes) | [docs/translation-plan.md](docs/translation-plan.md) |
| Timed chat (on hold, not in the first release) | [docs/timed-chat.md](docs/timed-chat.md) |
| Dependencies and why they are pinned | [docs/dependencies.md](docs/dependencies.md) |
| Third-party licenses | [docs/licenses.md](docs/licenses.md) |
| Plan and roadmap | [docs/implementation-plan.md](docs/implementation-plan.md) |

## Agent Skills

Project skills in [.claude/skills](.claude/skills) guide AI coding agents (and people) through `setup`,
`customize`, `deploy` and `security-review`. Only `deploy` touches a Cloudflare account, and only after the
operator approves each command. Guidance for agents: [AGENTS.md](AGENTS.md).

## Contributing and security

- Contributions are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Found a vulnerability? Report it privately as described in [SECURITY.md](SECURITY.md), never in a public issue,
  pull request or commit.

## License

[MIT](LICENSE) © chatpop contributors. Bundled third-party components keep their own licenses (for example the
Nunito font under the SIL Open Font License 1.1); see [docs/licenses.md](docs/licenses.md).
