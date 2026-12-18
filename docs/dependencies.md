# Dependencies

All dependencies are pinned to exact versions (`saveExact` in `pnpm-workspace.yaml`).
Only `esbuild` and `workerd` may run install scripts (`allowBuilds`).
Checked on 2026-12-11 (I-01) with Node.js 22.20.0 and pnpm 11.9.0.
Record the version, reason and license of every new or upgraded dependency here. Production dependencies (and the
ones they bring) also go in the table in [licenses.md](licenses.md), which `tests/unit/oss-docs.test.ts` keeps equal
to the installed production closure; the build ships their license texts (`THIRD_PARTY_LICENSES.txt`).

| Package | Version | Notes |
|---|---|---|
| react / react-dom | 19.3.1 | |
| hono | 5.0.1 | `Hono#request` / `basePath` verified by unit tests |
| vite | 8.4.2 | |
| @vitejs/plugin-react | 6.3.1 | peer `vite ^8` |
| @cloudflare/vite-plugin | 1.72.3 | Stays on 1.x; see below |
| wrangler | 4.175.0 | Requires Node.js >= 22.19; the minimum `@cloudflare/vite-plugin` 1.72.3 accepts (peer `^4.175.0`) |
| typescript | 7.0.2 | |
| vitest | 5.1.2 | peer `vite ^6.4 \|\| ^7 \|\| ^8` |
| @cloudflare/vitest-plugin | 1.12.1 | Workers Vitest integration (I-02). See below |
| @types/node | 26.6.12 | |
| @types/react / @types/react-dom | 19.3.3 / 19.3.0 | |
| @biomejs/biome | 2.6.10 | Lint + format (I-04); see below |
| zod | 4.6.7 | Added in I-03 for the shared protocol schemas (`src/shared/schemas`); runs in both the SPA and the Worker, no install scripts |
| tailwindcss / @tailwindcss/vite | 4.3.5 | I-05. Styling mapped to the CSS custom properties; `@tailwindcss/vite` peer `vite ^5.2 \|\| ^6 \|\| ^7 \|\| ^8`, verified with `pnpm build` on Vite 8.4.2 |
| @fontsource/nunito | 5.3.1 | I-05. Self-hosted Nunito 800 (Latin subset), SIL OFL 1.1; avoids external font requests. See `docs/design-tokens.md` |
| @testing-library/react / dom / user-event | 16.3.3 / 10.4.2 / 14.6.15 | I-05. Component tests (render, keyboard, focus) |
| happy-dom | 21.0.4 | I-05. DOM environment for component tests; implements `HTMLDialogElement.showModal` |
| @playwright/test | 1.66.0 | I-23. End-to-end tests in real browsers (`pnpm test:e2e`, `docs/testing.md`). Apache-2.0, dev-only, no install scripts: browsers are downloaded explicitly (`playwright install chromium`, in CI as its own step), so `allowBuilds` is unchanged. Chosen as the plan's E2E runner (§13); one package covers browser control, multiple independent contexts, request interception and the dev-server lifecycle |
| lucide-react | 1.90.0 | #83. POP reaction icons (`ThumbsUp`, `Heart`, `Zap`; plan §3 names Lucide for icons). ISC, no dependencies, peer `react ^16.5.1 \|\| … \|\| ^19`, no install scripts. Named imports only, so the build carries just those three icons: the SPA's JS grew by 9.5 kB (3.5 kB gzip) with all of #83, icons and reaction code together (418.4 → 427.9 kB, 127.2 → 130.8 kB gzip). 1.90.0 rather than 1.91.0 because 1.91.0 was younger than pnpm's minimum release age, which is kept rather than excluded. Existing icons are not migrated |
| flag-icons | 7.8.0 | UI-08 (#113). Country flags in the chat header: Unicode flag emoji show as two letters on Windows, so the flags are SVG files served from this site (the CSP allows images from `'self'` only and the build never inlines them as `data:` URLs: `assetsInlineLimit` in `vite.config.ts`). MIT, no dependencies, no install scripts. Only the two-letter 4:3 files are used (`src/client/features/profile/Flag.tsx`); covers all 249 current ISO 3166-1 codes of #94. The build copies 260 SVGs (2.4 MB on disk; a browser fetches only the one it shows), and the SPA's JS grows by the URL map (about 22 kB, 6 kB gzip). 7.8.0 was released 4 days before it was added: older than pnpm's minimum release age, which is kept |
| axe-core | 4.14.1 | I-17. Automated accessibility checks in the component tests (`tests/unit/client/axe.ts`). Used directly, without `vitest-axe` / `jest-axe` wrappers; verified to run under happy-dom 21.0.4 (all rules except `color-contrast`, which needs layout and is reported as incomplete there). No dependencies, no install scripts. MPL-2.0, dev-only: not bundled into the SPA |
| cldr-core / cldr-subdivisions-full | 49.0.0 / 49.0.0 | GEO-01. Dev only: `scripts/geo/build.ts` reads the ISO codes, subdivision containment, deprecated-code aliases and English subdivision names to generate `src/shared/geo/generated/` (docs/geo-data.md). Unicode-3.0; the generated data ships with the Unicode notice (docs/licenses.md "Data"). Plain JSON, no install scripts. Published 2026-10-22, past the minimum release age |

No package is used for Cloudflare Turnstile (I-19): the Worker calls Siteverify with `fetch`, and the SPA loads
Cloudflare's script from `challenges.cloudflare.com` at runtime (Cloudflare requires it not to be bundled, proxied or
cached), with a small typed wrapper in `src/client/features/turnstile`.

Motion (plan §3) is not installed: the reaction animations are CSS keyframes (`src/client/features/reactions/reactions.css`).

Worker runtime types are generated from `wrangler.jsonc` into `src/server/worker-configuration.d.ts`
(`pnpm cf-typegen`, workerd 1.20261210.1, `compatibility_date` 2026-12-07) instead of using `@cloudflare/workers-types`.

pnpm can resolve a package one patch behind its latest release (hono stayed at 5.0.0 until 5.0.1 was old enough);
this is pnpm 11's default minimum release age and is intentional supply-chain hardening.

## Decision: `@cloudflare/vite-plugin` stays on 1.x

Checked again on 2026-12-19 with 2.0.3 (Dependabot PR #160, closed). Version 2 is not a drop-in upgrade:

- It no longer reads `wrangler.jsonc` and refuses to start while one exists without a `cloudflare.config.ts`.
  That file uses a new configuration format (`@cloudflare/config`, re-exported by the `cf` CLI package as `cf/config`),
  while `pnpm cf-typegen`, `pnpm db:migrate:local`, the Workers Vitest integration, the routing tests and
  `pnpm check:deploy` keep reading `wrangler.jsonc`, so the two would have to be kept in step.
- `pnpm build` writes the Cloudflare Build Output (`.cloudflare/output/v1/`) instead of `dist/` and the
  `.wrangler/deploy/config.json` redirect, and Wrangler refuses to deploy a project that has that output:
  deploying moves to `cf deploy`. The deploy workflow, `scripts/check-dist.ts`, the deploy bundle and their tests
  would all change with it.
- The new deploy path cannot be verified without a Cloudflare account, and the deploy workflow is the one path that
  must not be changed unverified.

So the plugin stays on 1.x. 1.72.3 (2026-12-17) is pinned because it is the latest 1.x and, with `wrangler` 4.175.0
and `@cloudflare/vitest-plugin` 1.12.1, puts `pnpm dev`, `pnpm preview` and the tests on one `miniflare`
(5.20261210.1) and one workerd (1.20261210.1); 1.72.1 ran `vite dev` on its own `miniflare` 5.20261201.0-beta.
The migration to 2.x waits until production is prepared (#32), when the new deploy path can be verified against a
real environment.

## Decision: Biome for lint and format (I-04)

Added `@biomejs/biome` 2.6.10 on 2026-12-11 for `pnpm lint`, `pnpm format` and `pnpm format:check`.

- typescript-eslint 8.75.0 (latest) declares `typescript >=4.8.4 <6.1.0`, so it does not support TypeScript 7.0.2.
- oxlint's type-aware mode needs the separate `oxlint-tsgolint` binary, and its formatter (oxfmt 0.x) is pre-1.0.
- Biome is one self-contained binary (platform package via optional dependency, no install scripts),
  does not depend on the `typescript` package, and covers TS/TSX/JSX, JSON/JSONC, CSS (with Tailwind directives) and YAML.

Type-aware checks stay with `tsc` (`pnpm typecheck`). Biome's configuration is in `biome.json`;
it skips files ignored by git, the generated `src/server/worker-configuration.d.ts`,
the delivered brand assets in `public/assets`, and Markdown (left as authored to avoid churn in the plan documents).

## CI and Dependabot (I-04)

`.github/workflows/ci.yml` and `.github/workflows/deploy.yml` pin third-party actions to full commit SHAs
(version in a comment; checked for `deploy.yml` by `tests/unit/deploy-workflow.test.ts`);
Dependabot (`.github/dependabot.yml`) proposes weekly grouped updates for npm and GitHub Actions
with a 7-day cooldown. Major versions arrive as separate PRs; record the reason here when accepting one.

## Decision: Workers Vitest integration uses `@cloudflare/vitest-plugin` (I-02)

Checked on 2026-12-11. `@cloudflare/vitest-pool-workers` (latest 0.23.0) only supports `vitest ^4.1`
and bundles an older Wrangler, so it cannot run with vitest 5.1.2.
Its successor `@cloudflare/vitest-plugin` declares peer `vitest ^4.1.0 || ^5.0.0` and reads `wrangler.jsonc`.
1.12.1 is pinned because it depends on `miniflare` 5.20261210.1, the same version as `wrangler` 4.175.0 and
`@cloudflare/vite-plugin` 1.72.3, so tests and `pnpm dev` / `pnpm preview` run the same workerd (1.20261210.1).

The Workers Vitest integration dispatches requests to the Worker directly and bypasses the
Static Assets router, so the SPA / API routing on one origin is tested separately in Node with
Wrangler's `createTestHarness` (bundled with `wrangler`, no extra dependency).
That test also uses `experimental_readRawConfig`. Both are experimental Wrangler APIs:
when upgrading `wrangler`, check their changelog and re-run `pnpm test:integration`.
