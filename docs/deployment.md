# Deployment

Status: I-28. How to deploy chatpop to a new Cloudflare account reproducibly, and how to stop and remove it. The
staging / production split, custom domains and access restriction are I-32; making the service public is I-36 and
needs the operator's publication approval. Nothing here has been run against a real Cloudflare environment yet:
that check is an operator step (see the end of this page).

There are two ways to deploy, and both follow the same rules:

- **Manually**, from the operator's machine, guided by the deploy skill (`.claude/skills/deploy/SKILL.md`). Use it
  for the first setup (secrets, Turnstile) and for incidents.
- **The deploy workflow** (`.github/workflows/deploy.yml`), dispatched by hand in GitHub Actions and approved by
  a reviewer. Use it for routine deploys of `main`.

Related: [operations.md](operations.md) (emergency stop, deploy freeze), [protocol.md §9](protocol.md#9-emergency-stop),
[security-headers.md](security-headers.md), [threat-model.md](threat-model.md).

## Rules

- **Approval.** Every deploy, secret change, rollback or deletion needs the operator's explicit approval for that
  step. AI agents prepare and explain; they never run these themselves (AGENTS.md, deploy skill rule 1). In GitHub
  this is enforced by the `cloudflare` environment's required reviewers.
- **No paid changes.** chatpop targets the Workers Free plan with SQLite-backed Durable Objects. Nothing here
  enables a paid plan or product; application limits are not a billing cap.
- **No identifiers or secrets in the repository.** Account ids, hostnames, URLs, sitekeys of real widgets and
  credentials live only in the operator's shell, the GitHub environment or Cloudflare. `pnpm check:deploy` catches
  the common mistakes.
- **Stopped by default.** Every deploy passes `EMERGENCY_STOP` explicitly. The workflow defaults to `on`; `off`
  (serving users) needs publication approval and a typed confirmation (below).

## Reproducibility

A deploy is reproducible from its commit:

| What | How |
|---|---|
| Dependencies | `pnpm install --frozen-lockfile` from `pnpm-lock.yaml`, all versions pinned exactly (docs/dependencies.md); the deploy workflow uses no dependency cache |
| Toolchain | Node.js from `.nvmrc`, pnpm from `packageManager` in `package.json`, Wrangler from the lockfile |
| Actions | Pinned to full commit SHAs |
| Build | Once per run, in the `verify` job: `pnpm build` with `NODE_ENV=production` and the `TURNSTILE_SITE_KEY` repository variable, then `scripts/check-dist.ts` checks that exact output (Siteverify present, the development-only test-key exception compiled out, no test sitekey, the configured sitekey present, no `account_id`, the deploy redirect in place). The checked `dist` and `.wrangler/deploy/config.json` (the Cloudflare Vite plugin's redirect that `wrangler deploy` reads) are packed into a deterministic tar; the `deploy` job verifies its SHA-256 and deploys it without rebuilding |
| Configuration | `wrangler.jsonc` at that commit; `EMERGENCY_STOP` from the dispatch input |
| Record | The `verify` job summary and the `build-record-<run>-<attempt>` artifact (kept 90 days): commit, Node / pnpm / Wrangler versions, SHA-256 of `pnpm-lock.yaml` and `wrangler.jsonc`, the `emergency_stop` value, SHA-256 of every file in `dist` and of the deployed bundle; the `deploy` job summary adds the deployed version id. No URLs, account details or credentials. |

To check a deployed version against its commit, build that commit the same way and compare `dist.sha256` from the
record.

## Operator setup (once, outside the repository)

Done by the operator in the GitHub and Cloudflare dashboards. Nothing in this repository creates these, and their
values never go into the repository, an issue or a PR.

1. **Cloudflare API token.** Create a token limited to the one account with the permissions `wrangler deploy` needs
   for Workers scripts (edit). Give it no zone, DNS or account-settings permissions it does not need, and set an
   expiry. Rotate it when people with access change.
2. **Turnstile widget** for the deployment's hostname (deploy skill §3). Its sitekey is public but
   environment-specific; its secret key becomes a Worker secret in step 5.
3. **GitHub Environment `cloudflare`** (repository Settings → Environments). Every item is required:
   - **Required reviewers:** the operator (and anyone they trust). With a single reviewer, that reviewer approves
     their own dispatch, so the gate is a deliberate second click rather than a second person; with two or more,
     enable "Prevent self-review" so the person who dispatches cannot also approve.
   - **Turn off "Allow administrators to bypass configured protection rules"** (it is on by default). Otherwise a
     repository admin can deploy without the review and outside the branch rule.
   - **Deployment branches and tags:** "Selected branches and tags", only `main`. This is the restriction that
     holds: the workflow's own `main` check (the deploy guard) runs from the dispatched branch's copy of the
     workflow and scripts, so a branch could edit it away; the environment rule cannot be changed from a branch.
   - **Environment secrets:** `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and optionally `DEPLOY_BASE_URL`
     (the deployment's base URL, for the workflow's smoke test; a secret so it is masked in the public logs).
   Keep these as *environment* secrets, not repository secrets, so only the approved deploy job can read them.
4. **Repository variable** `TURNSTILE_SITE_KEY` (Settings → Secrets and variables → Actions → Variables): the
   widget's sitekey. It is public (it ships in the SPA), and a repository variable lets the `verify` job build and
   check the exact bundle that is deployed. Required for a deploy with `emergency_stop: off`.
5. **Worker secrets** `SESSION_SECRET`, `TURNSTILE_SECRET_KEY` and `PASSPORT_STAMP_SECRET` (POP Passport stamps), set from the operator's own terminal with
   `pnpm wrangler secret put` (deploy skill §4; the value is typed at the prompt or piped, never an argument). The
   workflow never sets Worker secrets. If the Worker does not exist yet, deploy it stopped first (below), then set
   the secrets. `PASSPORT_STAMP_SECRET_PREVIOUS` is set only during a key rotation (operations.md §1).
6. **D1 database** for the POP Passport backup (PASS-03, architecture.md ADR-009), from the operator's terminal
   (deploy skill §4): create it once per environment with the name in `wrangler.jsonc` `d1_databases`
   (`chatpop-passport`; staging and production use separate databases, #32), choosing its location when it is
   created (it cannot be moved later), then apply the migrations in `migrations/passport` to it before any deploy
   that needs them. Wrangler binds the database by `database_name`; its id is an environment identifier and is never
   committed (`pnpm check:deploy` fails on `d1-database-id-committed`). Without the database the backup API answers
   `503` and everything else works.
7. **Workers AI, only with the operator's approval** (translation fallback, TRANS-02, architecture.md ADR-010). The
   committed `wrangler.jsonc` has no `ai` binding, so `POST /api/translate` answers `503` and readers whose browser
   cannot translate on the device see the original. Turning the server path on is a reviewed change that adds
   `"ai": { "binding": "AI" }` to `wrangler.jsonc` and gives the Workers tests a local stand-in for it (an `ai`
   binding makes the test runner ask for a Cloudflare login). It enables a pay-per-use product on the account: the
   daily cap `TRANSLATION.dailyCap` keeps it within the free daily allocation, `TRANSLATION_STOP` stops it
   (operations.md §1), and the privacy policy must name Workers AI before it serves users (#31). The `TranslationBudget`
   Durable Object (migration `v2`) is created by the ordinary deploy and needs no setup.

## First deploy to a new account

1. Preflight locally: `pnpm install --frozen-lockfile`, the full checks and `pnpm check:deploy` (deploy skill §1).
   Read and accept the `workers-dev-public` warning: the Worker gets a public `workers.dev` URL. Restricting access
   (Cloudflare Access) is I-32; until then, keep the service stopped.
2. Deploy **stopped**: either dispatch the workflow with `emergency_stop: on`, or manually
   `pnpm build && pnpm wrangler deploy --var EMERGENCY_STOP:on` (deploy skill §5). A stopped service answers
   `503` to every session request and holds no user data.
3. Set the Worker secrets (operator setup step 5) and create the D1 database with its migrations (step 6).
4. Smoke test (deploy skill §6): `GET /api/health` answers `200`; `GET /api/session` answers `503`; the headers in
   security-headers.md are present.
5. Only with publication approval and the gates of I-31–I-36: serve users (below).

## Routine deploys with the workflow

1. On GitHub: Actions → **Deploy** → "Run workflow", branch `main`.
   - `emergency_stop`: `on` (default) keeps the service stopped. `off` serves users.
   - `confirm_open`: only for `off`, exactly `open the service`.
   - `lift_live_stop`: only for `off` when the live deployment is stopped (for example by a manual
     `--var EMERGENCY_STOP:on` that was never committed) and the operator has approved lifting it.
2. The **verify** job runs without secrets: the deploy guard, lint, format check, type check, `pnpm check:deploy`,
   `pnpm test` (including the production-build Turnstile test), the E2E suite, then the one production build, its
   checks (`scripts/check-dist.ts`), the build record and the packed bundle.
3. The **deploy** job waits for a reviewer of the `cloudflare` environment. The reviewer checks the commit, the
   inputs, the verify result and the build record, and approves or rejects.
4. After approval: the bundle's SHA-256 is checked against the one `verify` produced, `pnpm check:deploy` runs,
   the live deployment's `EMERGENCY_STOP` is read (`scripts/live-emergency-stop.ts`, printing only `on`, `off` or
   `unknown`), the deploy guard runs again with it, then `wrangler deploy --var EMERGENCY_STOP:<input>` and, if
   `DEPLOY_BASE_URL` is set, a smoke test that prints status codes only.

The **deploy guard** (`scripts/deploy-guard.ts`, rules in `scripts/deploy-guard-rules.ts`, unit-tested) refuses:

- any ref other than `main`;
- `emergency_stop` other than `on` / `off`;
- `off` without the exact confirmation;
- `off` while the committed `wrangler.jsonc` holds `EMERGENCY_STOP: "on"` (a durable stop: lift it by merging the
  revert first, operations.md §1 "Turn it off");
- `off` without a real (non-test) Turnstile sitekey;
- `off` while the live deployment is stopped, or its state cannot be read (nothing deployed yet, or Wrangler's
  output was not understood), unless `lift_live_stop` is set. This catches a stop that was set with `--var` or in
  the dashboard and never committed.

**Logs.** Actions logs of a public repository are public. Wrangler's output names the deployed URL and, on
authentication or permission errors, account details, so no step prints it: it is written to a file that is
deleted after the step. The log shows the version id; on failure only Wrangler's exit status and its
`[code: N]` error codes. Investigate a failure locally, from the operator's terminal (deploy skill §5), not by
printing more in the workflow. The live-state reader and the smoke test likewise print only a status word or HTTP
status codes, never response bodies, curl errors or the URL.

## Emergency stop and the deploy freeze

See [operations.md §1](operations.md#1-emergency-stop). For this workflow:

- **Disable it first.** Disabling the workflow is step 1 of the stop procedure: Actions → Deploy → "⋯" → **Disable
  workflow** (or `gh workflow disable deploy.yml` from the operator's terminal). Re-enable it when the stop is
  lifted. A disabled workflow cannot be dispatched.
- Even if it runs, a deploy with the default `on` keeps the service stopped; `off` is refused while the live
  deployment is stopped (unless `lift_live_stop` is set) and while the stop is committed (operations.md §1).
- The stop itself is usually faster by hand (deploy skill §7), because the workflow waits for its checks.

## Rollback

`pnpm wrangler deployments list`, then `pnpm wrangler rollback <version-id>` from the operator's terminal
(approval). A rollback restores the target version's variables, including `EMERGENCY_STOP`: read it first with
`pnpm wrangler versions view <version-id>`. If it is `off`, the rollback re-opens the service and needs
publication approval. During a stop, prefer redeploying stopped (deploy skill §7, operations.md §1). Durable Object
data and applied migrations do not roll back.

Rolling back across a change that adds a field to the stored per-session limit state (for example `reactions`,
added with POP Reactions) or to the connection attachment (for example `previousPartnerSessionId`, attachment v5,
UI-08) closes every connected socket: the older Worker's strict schema refuses the new field, so
it treats those connection attachments as broken (`internal_error`, 4500) and discards the saved limit rows (they
start empty again). Users reconnect and start over; plan such a rollback for a quiet time, or redeploy forward.

Durable Object migrations in `wrangler.jsonc` are append-only and irreversible once deployed: a reviewer approving
a deploy that adds one should know it.

## Removal

To remove a test deployment completely (approval for each step; irreversible):

1. Disable the deploy workflow.
2. `pnpm wrangler delete` from the operator's terminal: deletes the Worker and its Durable Object data.
3. In Cloudflare: delete the Turnstile widget, any Access application, route or DNS record created for it, and
   revoke the API token.
4. In GitHub: delete the `cloudflare` environment (or its secrets and variables).
5. Verify the former URL no longer answers.

## Operator verification still open

The issue's test (deploy to an access-restricted real environment, check it works, delete it) needs a Cloudflare
account and the operator's approval, so it has not been run. When it is, record the date, the commit and the
result (no URLs or ids) here, and use it to confirm:

- the workflow runs end to end with the environment approval and produces the build record;
- a stopped deploy answers `503` and an approved `off` deploy serves a chat between two browsers;
- disabling the workflow prevents a dispatch;
- `wrangler delete` and the removal steps leave nothing behind.
