# AGENTS.md

Guidance for AI coding agents (Claude Code and others) working in this repository.
The full plan lives in `docs/implementation-plan.md`; GitHub Issues `[I-xx]` are the unit of work.

## Project

chatpop — anonymous 1:1 random text chat on Cloudflare (Workers + Hono, SQLite-backed Durable Objects,
WebSocket Hibernation) with a React / TypeScript / Vite client. Nonprofit, no ads, OSS.

## Commands

| Task | Command |
|---|---|
| Install | `pnpm install` |
| Local dev (SPA + Worker on one origin; applies the local Passport D1 migrations first) | `pnpm dev` |
| Build | `pnpm build` |
| Preview build in workerd | `pnpm preview` |
| Type check | `pnpm typecheck` |
| All tests (unit + components + Workers integration) | `pnpm test` |
| Unit tests only (Node) | `pnpm test:unit` |
| Component tests only (happy-dom) | `pnpm test:client` |
| Integration tests only (workerd: routing, Worker, Durable Objects) | `pnpm test:integration` |
| End-to-end tests (Playwright, real browsers against `vite` dev; once: `pnpm exec playwright install chromium`) | `pnpm test:e2e` |
| The same E2E tests in WebKit, Safari's engine (opt-in, not in CI; once: `pnpm exec playwright install webkit`) | `pnpm test:e2e:webkit` |
| Local load run (opt-in, loopback only, not in CI; see `docs/operations.md`) | `pnpm test:load` |
| Lint (Biome; `pnpm lint:fix` to apply safe fixes) | `pnpm lint` |
| Format / check formatting | `pnpm format` / `pnpm format:check` |
| Regenerate Worker types after editing `wrangler.jsonc` | `pnpm cf-typegen` |
| Check deployment config for misconfiguration (no values printed) | `pnpm check:deploy` |
| Update the local D1 database of the Passport backup alone (a local SQLite file, never Cloudflare; `pnpm dev` runs it) | `pnpm db:migrate:local` |
| Regenerate the country / subdivision data (`pnpm geo:fetch` refreshes the Wikidata snapshot first; see `docs/geo-data.md`) | `pnpm geo:build` |
| Deploy (operator only, approval required; see `docs/deployment.md`) | Actions → Deploy (`.github/workflows/deploy.yml`, manual dispatch) |

CI (`.github/workflows/ci.yml`) runs lint, format check, typecheck, the deploy config check, test and build on every PR and push to `main`,
and the Playwright E2E suite in a parallel job (see `docs/testing.md`).

Requirements: Node.js >= 22.19 (see `.nvmrc`), pnpm 11 (via Corepack, pinned in `package.json`).

## Agent Skills

Project skills live in `.claude/skills/` (Claude Code loads them automatically; other agents can read them
as step-by-step guides). Only `deploy` touches a Cloudflare account, and only after the operator's explicit
approval of each command; the others work locally.

| Skill | Use it to |
|---|---|
| `setup` | check prerequisites, install dependencies, create `.dev.vars`, start `pnpm dev`, run the checks |
| `customize` | change the name, copy, logo, icons, colors or limits through the validated settings |
| `deploy` | deploy to Cloudflare with an approval gate: auth, Turnstile, secrets, smoke test, emergency stop, rollback, removal |
| `security-review` | review configuration, authorization, logging, limits and the publication gate; report vulnerabilities privately |

`tests/unit/skills.test.ts` keeps every skill in step with the repository and fails when one drifts:

- files and folders it names exist (dotfiles included; for `<placeholder>` paths the folder must exist or be
  created by the skill; `*` globs must match a file);
- identifiers it names (`THEME.stylesheet`, `documentTitle(...)`, `LimitsSchema`, `BRANDING` keys, required
  secrets, vars) are exported by `src/config`, configured, or used in `src/`; `/api/…` routes exist in
  `src/server/app.ts`;
- text limits it quotes (`name` ≤ 32 …) equal the `BrandingSchema` limits, and the Node.js version equals
  `engines` in `package.json`;
- every `pnpm <script>` is a real script, every `pnpm exec <bin>` / `pnpm <bin>` an installed binary, and
  `npx` is not used;
- `wrangler` appears only as `wrangler types` / `wrangler dev` (never `--remote`), except on lines that forbid it
  and in `deploy`, which may name its account commands only behind its approval gate;
- `.dev.vars` is only used with `grep -c`, `grep -q`, `test -f`, `cp`, `sed -i` or appended to; no
  `printenv`, `echo` of a secret, or key values; and the skill requires explicit approval for deploys.

Update the skills when commands or settings change; the test also feeds itself broken skill text to show each
rule fires.

## Layout

- `src/client` — React SPA (`components/` base UI; dev-only gallery at `/?gallery`, tokens in `docs/design-tokens.md`)
- `src/server` — Worker (Hono API under `/api`, Durable Objects)
- `src/shared` — protocol / Zod schemas / types shared by client and server; `src/shared/geo` the generated country /
  subdivision dataset (from `scripts/geo` and `data/geo`, `docs/geo-data.md`)
- `src/client/features/legal` — terms, privacy and contact page texts: drafts with `TODO(operator)` placeholders (`docs/legal-review.md`)
- `src/config` — branding, theme, limits, all validated (how to rebrand: `docs/customization.md`, `customize` skill)
- `.claude/skills` — Agent Skills (`setup`, `customize`, `deploy`, `security-review`)
- `examples/themes` — example alternative themes (not shipped)
- `public/assets` — brand assets (logo, favicons, `theme.css`); do not replace the logo without review
- Root: `README.md` / `README.ja.md`, `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`;
  `.github/ISSUE_TEMPLATE` and `.github/pull_request_template.md`. Third-party licenses: `docs/licenses.md`.
  `tests/unit/oss-docs.test.ts` checks their links, commands, license table and required statements
- `tests/{unit,integration,e2e,load}` — `tests/integration/workerd` runs inside workerd (Workers Vitest integration),
  `tests/integration/routing` drives the Static Assets router through Wrangler's test harness,
  `tests/unit/client` holds React component tests (happy-dom), `tests/unit/skills.test.ts` checks the Agent Skills,
  `tests/load` the opt-in local load run

## Rules

- One issue per PR. Do not start an issue before its dependencies are closed. Keep out-of-scope changes out.
- Never log, store or persist chat message bodies, tokens, cookies, secrets or raw IPs. Worker log lines are only
  `console.<level>(JSON.stringify({ event, category }))` with a fixed category; `tests/unit/log-audit.test.ts` enforces it.
- Render chat text as plain text; never interpret HTML.
- The server is the source of truth for matching state; never trust client-supplied destinations.
- Secrets go in `.dev.vars` locally (git-ignored) and `wrangler secret` when deployed — never in `wrangler.jsonc` or commits.
- Do not deploy, change Cloudflare plans, or make anything public without explicit operator approval. Never generate
  load against a deployed environment; operations and the emergency stop: `docs/operations.md`.
- This repository is public: no secrets, environment identifiers or vulnerability details in issues, PRs or commits.
  Vulnerabilities are reported privately (`SECURITY.md`).
- Dependencies are pinned to exact versions. Record the version, reason and license of every new or upgraded one in
  `docs/dependencies.md`; production dependencies (and the ones they bring) also go in the `docs/licenses.md` table,
  which `tests/unit/oss-docs.test.ts` keeps equal to the installed production closure.
- Design: follow `docs/design-guidelines.md` (Acid Green; replaces the old Soft Pop pink/purple, plan §8). Lime for accents, the primary CTA (charcoal text) and
  your own bubbles, charcoal text, no white-on-lime or lime-on-white; no gradients, glass, mascots or heavy shadows; colors
  only via CSS custom properties. The renewal is tracked in the UI Renewal milestone (`docs/ui-renewal-plan.md`).
