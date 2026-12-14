---
name: security-review
description: Review chatpop for security and privacy problems — configuration and secrets, authorization of HTTP and WebSocket events, logging and storage of personal data, rate limits and resource caps, security headers, plain-text rendering, and the pre-publication gate. Use when reviewing a change or PR for security, before any deploy or before making the service public, or when someone asks whether chatpop is safe to publish. Vulnerabilities are reported privately, never in public issues, PRs or commits.
---

# Security review for chatpop

chatpop is anonymous 1:1 chat on Cloudflare Workers with a single Matching Coordinator Durable Object. The
repository is **public**. This skill checks a change (or the whole tree before publication) against the
project's security rules and reports what it finds without disclosing exploitable details publicly.

Sources of truth: `AGENTS.md` (rules), `docs/threat-model.md`, `docs/protocol.md`, `docs/architecture.md`,
`docs/security-headers.md`, `src/config/limits.ts`, `docs/implementation-plan.md` §7 and §14.

## Disclosure rules (read first)

1. **Nothing exploitable goes public.** Do not write vulnerability details, reproduction steps, payloads,
   bypasses of limits, concrete abuse thresholds framed as bypasses, secrets, account or environment
   identifiers into GitHub issues, PR descriptions, review comments, commit messages, docs or code comments.
2. **Report privately.** Tell the operator in this chat. Point to the private path in `SECURITY.md`:
   GitHub Private Vulnerability Reporting on the repository ("Security" tab → "Report a vulnerability").
   It must stay enabled before and after publication. If it is ever unavailable (the button is missing), say so
   and suggest that the operator enable it in the repository settings (their decision); until then the finding
   stays in this chat. Do not open a public issue for it, even a vague one, unless the operator decides to after
   the fix ships.
3. **Public wording, when a fix is public.** A fixing PR or commit describes the change neutrally
   ("validate X before Y", "tighten Z") without describing how to exploit the old behaviour. In a public review
   comment, write only that a change is needed and that details were shared privately.
4. **Leaked secret?** Do not repeat it anywhere. Tell the operator which file or log holds it (not the value),
   that it must be rotated (`.claude/skills/deploy`, step 4) and that removing it from git history is not
   enough on its own.
5. Never run attacks against a deployment you were not explicitly asked to test, never against other people's
   services, and never load-test production.

## How to run a review

1. **Scope.** For a change: `git diff --stat origin/main...HEAD` and read the diff. Before publication: the
   whole tree plus the deployment settings. Note which checklist sections the change touches.
2. **Automated checks** (all must pass):

   ```bash
   pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build
   pnpm check:deploy
   ```

   `pnpm check:deploy` detects deployment misconfiguration (secrets in `vars`, missing `secrets.required`,
   invalid `EMERGENCY_STOP`, committed account ids or routes, values in `.dev.vars.example`, tracked secret
   files, public `workers.dev` exposure) and prints names, never values. Its table is in
   `.claude/skills/deploy/SKILL.md`.
3. **Checklist** below, section by section. Each finding needs a file and line, why it matters, and a fix.
4. **Report** (format at the end), privately when it is a vulnerability.

## Checklist

### Configuration and secrets

- `wrangler.jsonc`: no secret in `vars`; `secrets.required` lists `SESSION_SECRET`, `PASSPORT_STAMP_SECRET` and
  `TURNSTILE_SECRET_KEY`; `EMERGENCY_STOP` is `on` / `off` in every scope; no `account_id`; routes and custom
  domains only with the operator's agreement; Durable Object migrations only appended, never edited; no D1
  `database_id` (bound by `database_name`), and files in `migrations/passport` only appended, never edited.
- No secret or environment identifier in tracked files:
  `git grep -nIE '(secret|token|password|api[_-]?key)\s*[:=]\s*["'"'"']?[A-Za-z0-9+/_-]{16,}'` and review each hit
  (test fixtures with obviously fake values are fine). `.dev.vars`, `.env*`, `.wrangler/` stay untracked.
- Turnstile test keys work only in development builds on loopback (`src/server/security/human-verification.ts`);
  no runtime switch relaxes Turnstile; a production build never embeds a test sitekey.
- `SESSION_SECRET` is used only for session HMAC, `PASSPORT_STAMP_SECRET` only for Passport stamps.
- `.github/workflows/deploy.yml` starts only by manual dispatch, deploys only from the job gated by the
  `cloudflare` environment, reads credentials only from environment secrets in the deploy step, keeps Wrangler's
  output out of the public log and defaults to `EMERGENCY_STOP` `on` (`tests/unit/deploy-workflow.test.ts`).
- Dependencies are pinned to exact versions with a reason in `docs/dependencies.md`; CI actions are pinned
  by commit SHA; the CI workflow keeps `permissions: contents: read` and needs no secrets.

### Authorization and trust boundaries

- The server is the source of truth: no client-supplied destination, partner, state or `sessionId` is ever
  trusted. Pairs are routed by the server's own index; `matchId` must equal the sender's current match.
- Every frame and body is validated with the shared Zod schemas (`src/shared/protocol`, `src/shared/schemas`)
  before use, with the frame size checked before parsing; unknown versions are fatal.
- `POST /api/session` and the `/api/ws` upgrade check Origin (`src/server/security/origin.ts`) and the signed
  `__Host-` cookie (`Secure`, `HttpOnly`, `SameSite=Strict`) before doing anything else.
- The Passport backup (`src/server/routes/passport.ts`) finds a backup only from its sync cookie or recovery
  phrase, never from an id in the request; checks Origin on every changing request; merges only stamps whose
  signature checks out; and never reads the session cookie (nor do the chat routes read the Passport cookie).
- Durable Object state transitions stay synchronous (no `await` between reading and writing matching state);
  attachments are validated on restore and inconsistent connections are ended.
- Reports and blocks (`src/server/durable-objects/safety-store.ts`) are only readable through the operator's
  Cloudflare account; no HTTP path exposes them.

### Logging and storage (privacy)

- Never log, store or persist message bodies, tokens, cookies, secrets or raw IPs: not in app logs, Durable
  Object storage, attachments, error bodies or analytics. Find every log call with
  `git grep -nE 'console\.(log|info|warn|error|debug)' -- src` and check that each emits only
  `{event, category}` with a fixed category (`errorCategory`), never an error message, stack, request,
  header or URL.
- Storage stays bounded and time-limited: DO SQLite tables are `session_limits`, `blocks` and `reports` (with
  TTL and caps); the D1 Passport backup holds `passports`, `passport_sessions` and `passport_count`, with credential
  hashes only, the caps and the retention purge of `PASSPORT.backup`. A new table or attachment field needs a documented purpose, bound and expiry.
- Error responses carry codes only.

### Limits and resource protection

- Limits live in `src/config/limits.ts` and are validated by `LimitsSchema` when the module loads; behaviour matches
  `docs/protocol.md` §8 and §9.
- Per-session limits (frames, messages, error replies, violations, connections, requeue cooldown) are keyed
  by the internal session id and survive reconnects and hibernation; the global caps (connections, queue,
  reports) still hold.
- New event types or endpoints get a limit and count toward violations; nothing lets one client make the
  server do unbounded work or send unbounded replies.
- The emergency stop refuses new sessions and connections and closes open ones.

### Headers and rendering

- `src/server/security/headers.ts` is the single source of security headers; its tests still pass; the CSP
  has no `'unsafe-inline'` / `'unsafe-eval'` in production; new external resources are justified in
  `docs/security-headers.md`.
- Chat text is rendered as plain text: no `dangerouslySetInnerHTML`, `innerHTML`, Markdown or link
  auto-detection (`git grep -nE 'dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML' -- src`).
- No partner identifier, IP, location or session id reaches the client.

### Before deploying or publishing

- `pnpm check:deploy` has no errors and every warning is accepted by the operator.
- Every deploy and every publication step needs the operator's explicit approval (`.claude/skills/deploy`).
- A public deployment starts with `EMERGENCY_STOP=on`; opening it needs the operator's recorded approval and the
  gates in `docs/implementation-plan.md` §14 and I-31–I-36 (legal, moderation, monitoring and cost).
- Test environments are access-restricted and separated from production; unused test resources are removed.
- `docs/threat-model.md` still describes the system; new residual risks are written abstractly.

## Report format

In chat, to the operator:

```text
Security review: <scope> at <commit>
Automated checks: pass / fail (which)
Findings:
  [high|medium|low] <short title> — <file:line> — <why> — <fix>
Not checked: <what and why>
Private follow-up: <findings that need private handling, or "none">
```

Rank by impact: secret or personal-data exposure and authorization bypasses first, then resource exhaustion
and configuration, then hardening. If there are no findings, say what was checked rather than "secure". Only
non-sensitive findings (style, docs, hardening without an exploit path) may go into a public PR review.
