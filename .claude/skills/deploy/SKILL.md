---
name: deploy
description: Guide an operator through deploying chatpop to Cloudflare (Workers + Durable Objects) — Cloudflare authentication, Turnstile and secrets, build and deploy, smoke test, emergency stop, rollback and teardown. Use when someone asks to deploy, publish, ship to Cloudflare, set Worker secrets, check a deployment, stop the service or remove a deployment. Every command that changes anything on Cloudflare needs the operator's explicit approval first.
---

# Deploy chatpop to Cloudflare

You guide; the operator decides. chatpop is a public repository and a public-facing chat service, so a deploy
can expose people to the service and can cost the operator money. This skill never deploys, changes a plan or
makes anything public on its own initiative.

Related: `wrangler.jsonc` (comments explain every setting), `docs/protocol.md` §9 (emergency stop),
`docs/security-headers.md`, `docs/threat-model.md`, `.claude/skills/security-review` (run it before the first
public deploy), `docs/deployment.md` (reproducible deploys, the deploy workflow, removal). The staging /
production split is I-32. This skill describes the manual path; routine deploys of `main` can also go through
the deploy workflow (`.github/workflows/deploy.yml`), described below.

## Hard rules

1. **Approval gate.** Before each command that changes Cloudflare state, stop and ask the operator, then wait
   for a clear "yes" in chat for *that* command. Approval does not carry over to the next command, another
   environment or a later session. Commands that need it include `wrangler deploy`, `wrangler versions deploy`,
   `wrangler secret put` / `delete`, `wrangler rollback`, `wrangler delete`, any route, custom-domain, DNS,
   Access or Turnstile change, anything in the dashboard, and dispatching or re-enabling the deploy workflow
   (`gh workflow run` / `gh workflow enable`; never run these yourself, the operator dispatches it in GitHub).
   Read-only commands (`wrangler whoami`,
   `wrangler deployments list`, `wrangler secret list`, `wrangler deploy --dry-run`) need no gate.
2. **State scope, cost and auth before asking.** Every approval request says, in plain words:
   - **Exposure:** who can reach the result (public `workers.dev` URL, a custom domain, access-restricted
     staging) and whether the service accepts chats (`EMERGENCY_STOP` value).
   - **Cost:** whether it stays on the operator's current plan. chatpop targets the Workers Free plan with
     SQLite-backed Durable Objects; application limits are not a billing cap.
   - **Account:** which Cloudflare account and Worker name it touches (ask the operator to confirm; do not
     repeat account ids back into files, issues or PRs).
3. **Never change plans or billing.** Do not enable a paid plan, paid add-on, usage-based product or Workers
   Paid feature, and do not accept terms in the dashboard. If something needs one, stop and tell the operator.
4. **Never handle secret values.** Secrets are generated and entered by the operator so they never appear in
   the chat, the terminal scrollback you read, shell history, files or logs:
   - Do not ask the operator to paste a secret into the chat. If they do, tell them it should be rotated.
   - Do not pass secret values as command arguments or write them to any file, including `.dev.vars`.
   - Never print `.dev.vars`, `.env*`, `wrangler secret` values or Wrangler's OAuth config; `wrangler secret
     list` (names only) is fine.
5. **No environment identifiers in the repository.** Account ids, zone ids, non-public hostnames, Turnstile
   sitekeys of real widgets, dashboard URLs and `wrangler whoami` output stay out of commits, issues, PRs and
   docs. Pass them through the environment (`CLOUDFLARE_ACCOUNT_ID`, untracked `.env.production.local`) or
   the dashboard. `pnpm check:deploy` flags the common cases.
6. **Never open the service without the publication gate.** A deployment reachable by the public starts with
   `EMERGENCY_STOP=on`. Turning it `off` for real users needs the operator's explicit publication approval and
   the gates in `docs/implementation-plan.md` §14 and I-31–I-36 (legal, moderation, monitoring). Suggest
   access restriction (Cloudflare Access) for test environments.

## 1. Preflight (local, no approval needed)

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build
pnpm check:deploy
```

`pnpm check:deploy` reads `wrangler.jsonc`, `.dev.vars.example` and the git index and reports misconfiguration
without printing any value:

| Finding | Meaning | Severity |
|---|---|---|
| `secret-in-vars` | A credential-like name or a required secret is in `vars` (committed, shown in the dashboard) | error |
| `secret-not-required` | `secrets.required` misses `SESSION_SECRET`, `TURNSTILE_SECRET_KEY` or `PASSPORT_STAMP_SECRET` | error |
| `emergency-stop-invalid` | `vars.EMERGENCY_STOP` is not exactly `on` / `off` in some scope (vars are not inherited by `env.*`) | error |
| `passport-stop-invalid` | `vars.PASSPORT_STOP` is set to something other than `on` / `off` in some scope | error |
| `account-id-committed` | `account_id` is in the committed config | error |
| `d1-database-id-committed` | A D1 `database_id` / `preview_database_id` is in the committed config (an environment identifier) | error |
| `example-has-value` | `.dev.vars.example` holds a value other than Cloudflare's published Turnstile test keys, also in a commented-out `NAME=value` line (a trailing ` # comment` is not a value) | error |
| `secret-file-tracked` | `.dev.vars`, `.env*`, key files or `.wrangler/` are tracked by git | error |
| `wrangler-unreadable` | `wrangler.jsonc` does not parse | error |
| `routes-committed` | A route or custom domain is committed; confirm it may be public | warning |
| `workers-dev-public` | `workers_dev` is not `false` at the top level, or is `true` in an `env.*` scope, so a deploy gets a public `workers.dev` URL | warning |
| `example-missing` | `.dev.vars.example` is missing | warning |

Errors block the deploy. Each warning goes into the approval request (rule 2) for the operator to accept or fix.
`workers-dev-public` is expected today: say that the deploy will be publicly reachable at a `workers.dev` URL.

Also confirm the branch is `main` at a commit whose CI is green, and that the working tree is clean
(`git status --short`), so the deploy matches reviewed code.

## 2. Authenticate (operator)

The operator signs in themselves; you never handle their password, API token or OAuth tokens.

- Interactive: the operator runs `pnpm wrangler login` and completes it in their browser.
- Token: the operator exports `CLOUDFLARE_API_TOKEN` (scoped to the one account, Workers edit only) and, if
  they have several accounts, `CLOUDFLARE_ACCOUNT_ID`, in their own shell. Never write them to a file.

Then run `pnpm wrangler whoami` and ask the operator to confirm the account is the intended one. Do not copy
the email or account id into anything persistent.

## 3. Turnstile (operator, in the dashboard)

chatpop refuses Turnstile test keys outside local development, so a deployment needs a real widget
(I-19, `src/shared/turnstile`, `src/server/security/human-verification.ts`):

1. The operator creates a widget for the deployment's hostname (no additional products, no paid features).
2. The **sitekey** is public but environment-specific: build with it from the environment, never commit it:
   `VITE_TURNSTILE_SITE_KEY` in the operator's shell or an untracked `.env.production.local`.
   A production build without a real sitekey still succeeds but the start screen reports that verification
   is unavailable.
3. The **secret key** goes to the Worker in step 4.

## 4. Secrets (approval gate)

Both are listed in `secrets.required` in `wrangler.jsonc`. Ask for approval, naming the Worker and account,
then let the operator run the commands in their own terminal. Wrangler prompts for the value, so it is never an
argument or in history:

```bash
pnpm wrangler secret put TURNSTILE_SECRET_KEY
```

For `SESSION_SECRET` (HMAC key for session cookies, at least 32 random characters, used for nothing else),
generate and pipe it so nobody sees it:

```bash
openssl rand -base64 32 | pnpm wrangler secret put SESSION_SECRET
```

For `PASSPORT_STAMP_SECRET` (HMAC key for POP Passport stamps, at least 32 random characters, different from
`SESSION_SECRET`, used for nothing else), the same way:

```bash
openssl rand -base64 32 | pnpm wrangler secret put PASSPORT_STAMP_SECRET
```

Without it chat works but no stamp is issued and the Passport backup answers `503`. Rotate it only when it may
have been exposed: first put the current value in `PASSPORT_STAMP_SECRET_PREVIOUS` (optional, not in
`secrets.required`), then a new one in `PASSPORT_STAMP_SECRET`, each with its own approval (docs/operations.md §1).

Rotating `SESSION_SECRET` ends every session; rotate it whenever it may have been exposed. If the Worker does
not exist yet Wrangler may offer to create it: that is a deploy, so it falls under the same approval and must
follow step 5's `EMERGENCY_STOP=on` rule. Verify with `pnpm wrangler secret list` (names only).

### POP Passport backup database (approval gate)

The optional Passport backup (PASS-03) uses the D1 database named in `wrangler.jsonc` `d1_databases`
(`chatpop-passport`, binding `PASSPORT_DB`). Once per environment (staging and production get separate
databases, #32), with an approval for each command:

```bash
pnpm wrangler d1 create chatpop-passport                       # approval gate: creates a database
pnpm wrangler d1 migrations list PASSPORT_DB --remote          # read-only: what is not applied yet
pnpm wrangler d1 migrations apply PASSPORT_DB --remote         # approval gate: changes the schema
```

- Ask the operator where the data should live before `create` (`--location`, or `--jurisdiction` where they need
  one): it cannot be changed afterwards. The database is bound by name.
- If `create` offers to write the database id into `wrangler.jsonc`, decline: the id is an environment identifier
  and `pnpm check:deploy` refuses it (`d1-database-id-committed`).
- Apply new migrations before the deploy whose code needs them, and say in the approval request which files will
  run. Migrations are append-only; never edit an applied one.
- Without the database, chat works and the backup API answers `503`.

## 5. Build and deploy (approval gate)

The Cloudflare Vite plugin writes the deployable Worker config during `pnpm build`; `wrangler deploy` picks it up.

```bash
pnpm build
pnpm wrangler deploy --dry-run                      # read-only: bundles and validates
pnpm wrangler deploy --var EMERGENCY_STOP:on        # approval gate
```

- Deploy with `--var EMERGENCY_STOP:on` unless the operator has given publication approval (rule 6); the
  committed `"off"` is the local-development value.
- Durable Object migrations in `wrangler.jsonc` are append-only. A deploy that adds a migration changes stored
  data irreversibly: call it out in the approval request.
- Report the result as "deployed version <id> to <Worker name>"; keep the URL in the chat, not in the repo.

## 6. Smoke test (read-only)

Against the URL the operator gives you (`$BASE`, e.g. exported in their shell):

```bash
curl -sS "$BASE/api/health"
curl -sSI "$BASE/" | grep -iE 'content-security-policy|strict-transport-security|x-frame-options'
curl -sSI "$BASE/api/session" | grep -iE 'cache-control|content-security-policy'
```

- `GET /api/health` answers; the SPA shell and `/api/*` carry the headers in `docs/security-headers.md`.
- With `EMERGENCY_STOP=on`: `GET /api/session` answers 503 `service_unavailable` (docs/protocol.md §2, §9).
- With the service open (only after approval): two independent browsers can match, chat, end and requeue.
- Never print cookies, `Set-Cookie` values or Turnstile tokens while testing; use `-I` and filter headers.
- Check `pnpm wrangler tail` only with the operator's agreement; logs carry `{event, category}` only, and if
  you ever see a message body, token, cookie or IP in them, stop and treat it as a security finding
  (`.claude/skills/security-review`).

## 7. Stop, roll back, remove

- **Emergency stop** (refuses new sessions and connections and ends open ones, docs/protocol.md §9), in the
  order of docs/operations.md §1: first the operator disables the deploy workflow (deploy freeze), then
  `pnpm wrangler deploy --var EMERGENCY_STOP:on`, or set the variable to `on` in the dashboard. It is a
  deploy, so ask, but propose it immediately when there is abuse, a leak or runaway cost; the operator can
  approve with one word. Re-opening (`off`) always needs publication approval.
- **Roll back** to an earlier version: `pnpm wrangler deployments list`, then
  `pnpm wrangler rollback <version-id>` (approval gate). Code rolls back; Durable Object data and applied
  migrations do not.
  - **A rollback also restores that version's vars, including `EMERGENCY_STOP`.** Rolling back to a version
    built with the committed `"off"` silently re-opens a service that was stopped with
    `--var EMERGENCY_STOP:on`.
  - Before asking, read the target version's value with `pnpm wrangler versions view <version-id>`
    (read-only) and put it in the approval request's **Exposure** field.
  - If the target's `EMERGENCY_STOP` is `off`, the rollback re-opens the service: it needs the rule-6
    publication approval, not only the rollback approval.
  - While the emergency stop is on, prefer fixing forward with `pnpm wrangler deploy --var EMERGENCY_STOP:on`
    over a rollback.
- **Remove** a test deployment: `pnpm wrangler delete` (approval gate, say it is irreversible and deletes the
  Durable Object data). Its Passport database is separate: `pnpm wrangler d1 delete chatpop-passport` (approval
  gate, irreversible apart from D1 Time Travel; never on production without an explicit, specific instruction). Also ask the operator to remove the Turnstile widget, Access application and
  custom-domain records they created for it. Never delete the production Worker without an explicit,
  specific instruction.

## 8. The deploy workflow

`.github/workflows/deploy.yml` (docs/deployment.md) deploys `main` from GitHub Actions. It starts only when the
operator dispatches it, and its deploy job waits for a reviewer of the `cloudflare` GitHub Environment, which holds
the credentials. The operator creates that environment, its protection rules, secrets and variables; never create
or change them yourself.

- It runs the same checks as §1 (including `pnpm check:deploy` and the E2E suite) before the approval, builds
  once with `NODE_ENV=production`, checks and records that build, and deploys exactly it (SHA-256 checked),
  always with `--var EMERGENCY_STOP:<input>`.
- The `emergency_stop` input defaults to `on`. `off` needs the `confirm_open` input `open the service`, a real
  Turnstile sitekey and a committed `off`, and it is refused while the live deployment is stopped unless
  `lift_live_stop` is set; it falls under rule 6 like a manual deploy.
- While the emergency stop is on, the operator disables the workflow first (deploy freeze, docs/operations.md §1).
- The workflow's logs are public, so it never prints Wrangler's output: a failed deploy shows only the exit status
  and error codes. Investigate failures from the operator's terminal, never by adding output to the workflow.
- The environment's "Deployment branches: main only" rule and turning off the admin bypass are what enforce the
  gate (docs/deployment.md); the workflow's own checks can be edited on a branch.
- When helping with it, explain the inputs and what the reviewer should check; the dispatch and the approval
  are the operator's.

## Reporting

Tell the operator, in chat: what ran, the Worker name, the version id, the `EMERGENCY_STOP` value, which smoke
checks passed and anything left undone. Do not commit deployment URLs, ids or logs. If you found a security
problem along the way, follow `.claude/skills/security-review` (private reporting, never a public issue).
