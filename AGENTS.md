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
| Local dev (SPA + Worker on one origin) | `pnpm dev` |
| Build | `pnpm build` |
| Preview build in workerd | `pnpm preview` |
| Type check | `pnpm typecheck` |
| All tests (unit + components + Workers integration) | `pnpm test` |
| Unit tests only (Node) | `pnpm test:unit` |
| Component tests only (happy-dom) | `pnpm test:client` |
| Integration tests only (workerd: routing, Worker, Durable Objects) | `pnpm test:integration` |
| End-to-end tests (Playwright, real browsers against `vite` dev; once: `pnpm exec playwright install chromium`) | `pnpm test:e2e` |
| Lint (Biome; `pnpm lint:fix` to apply safe fixes) | `pnpm lint` |
| Format / check formatting | `pnpm format` / `pnpm format:check` |
| Regenerate Worker types after editing `wrangler.jsonc` | `pnpm cf-typegen` |

CI (`.github/workflows/ci.yml`) runs lint, format check, typecheck, test and build on every PR and push to `main`,
and the Playwright E2E suite in a parallel job (see `docs/testing.md`).

Requirements: Node.js >= 22.19 (see `.nvmrc`), pnpm 11 (via Corepack, pinned in `package.json`).

## Agent Skills

Project skills live in `.claude/skills/` (Claude Code loads them automatically; other agents can read them
as step-by-step guides). They only work locally and never deploy or touch a Cloudflare account.

| Skill | Use it to |
|---|---|
| `setup` | check prerequisites, install dependencies, create `.dev.vars`, start `pnpm dev`, run the checks |
| `customize` | change the name, copy, logo, icons, colors or limits through the validated settings |

`tests/unit/client/skills.test.ts` checks that the skills name only existing `pnpm` scripts and files, set
up the secrets the Worker requires, and mention Cloudflare account commands only to forbid them. Update the
skills when commands or settings change.

## Layout

- `src/client` — React SPA (`components/` base UI; dev-only gallery at `/?gallery`, tokens in `docs/design-tokens.md`)
- `src/server` — Worker (Hono API under `/api`, Durable Objects)
- `src/shared` — protocol / Zod schemas / types shared by client and server
- `src/config` — branding, theme, limits, all validated (how to rebrand: `docs/customization.md`, `customize` skill)
- `.claude/skills` — Agent Skills (`setup`, `customize`)
- `examples/themes` — example alternative themes (not shipped)
- `public/assets` — brand assets (logo, favicons, `theme.css`); do not replace the logo without review
- `tests/{unit,integration,e2e}` — `tests/integration/workerd` runs inside workerd (Workers Vitest integration),
  `tests/integration/routing` drives the Static Assets router through Wrangler's test harness,
  `tests/unit/client` holds React component tests (happy-dom)

## Rules

- One issue per PR. Do not start an issue before its dependencies are closed. Keep out-of-scope changes out.
- Never log, store or persist chat message bodies, tokens, cookies, secrets or raw IPs.
- Render chat text as plain text; never interpret HTML.
- The server is the source of truth for matching state; never trust client-supplied destinations.
- Secrets go in `.dev.vars` locally (git-ignored) and `wrangler secret` when deployed — never in `wrangler.jsonc` or commits.
- Do not deploy, change Cloudflare plans, or make anything public without explicit operator approval.
- This repository is public: no secrets, environment identifiers or vulnerability details in issues, PRs or commits.
- Dependencies are pinned to exact versions; record the reason when adding or upgrading one (`docs/dependencies.md`).
- Design: follow plan §8 (Soft Pop). No black outlines, italics, hard shadows or neo-brutalism; colors only via CSS custom properties.
