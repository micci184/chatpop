# Contributing to chatpop

Thanks for your interest. chatpop is a nonprofit, open-source project (MIT). Issues and pull requests in English or
Japanese are welcome.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE) of this repository,
and you take part under the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Security issues are never reported publicly.** Follow [SECURITY.md](SECURITY.md).
- Look for an existing issue first. For anything larger than a small fix, open an issue to agree on the approach
  before writing code. Work is tracked as GitHub issues titled `[I-xx] ...`; the plan behind them is
  [docs/implementation-plan.md](docs/implementation-plan.md).
- One issue per pull request. Keep unrelated changes out.

## Set up

Follow the quick start in [README.md](README.md#quick-start-local), or the `setup` skill
([.claude/skills/setup/SKILL.md](.claude/skills/setup/SKILL.md)). Use only local values: never a real secret, and never
a deployment you do not operate.

## Checks

Run these before opening a pull request; CI runs the same:

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm check:deploy
pnpm test
pnpm build
pnpm test:e2e
```

`pnpm lint:fix` and `pnpm format` apply safe fixes. What each suite covers and how to write deterministic tests:
[docs/testing.md](docs/testing.md).

## Project rules

These are enforced in review (and partly by tests). The full list is in [AGENTS.md](AGENTS.md#rules).

- **Privacy.** Never log, store or persist message bodies, tokens, cookies, secrets or raw IPs. Server log lines are
  only `{ event, category }` (checked by `tests/unit/log-audit.test.ts`).
- **Plain text.** Chat text is rendered as plain text; HTML is never interpreted.
- **Server is the source of truth** for matching state and delivery; never trust client-supplied destinations.
- **Secrets** go in `.dev.vars` locally (git-ignored) and in Wrangler secrets when deployed, never in
  `wrangler.jsonc` or a commit.
- **Public repository.** No secrets, environment identifiers (account ids, hostnames, real sitekeys) or vulnerability
  details in issues, pull requests or commits.
- **Dependencies** are pinned to exact versions. Record the version, reason and license of every new or upgraded one
  in [docs/dependencies.md](docs/dependencies.md); production dependencies (and the production dependencies they
  bring) also go in the table in [docs/licenses.md](docs/licenses.md), which a test keeps complete.
- **Design** follows the Acid Green guidelines ([docs/design-guidelines.md](docs/design-guidelines.md), replacing the
  old Soft Pop rules): colors only through CSS custom properties; lime for accents and your own bubbles, charcoal text,
  no white-on-lime or lime-on-white, no gradients, glass or heavy shadows. Do not replace the logo without review.
- **Docs and skills** change with the code: update the relevant file in `docs/` and the Agent Skills in
  `.claude/skills` when commands or settings change (`tests/unit/skills.test.ts` catches drift).
- **No deploys from contributions.** Deploying, changing Cloudflare settings or making anything public is the
  operator's decision ([docs/deployment.md](docs/deployment.md)).

## Pull requests

- Title: `[I-xx] Short summary` when it implements an issue, otherwise a short imperative summary.
- Describe what changed and why, how you tested it, and link the issue (`Closes #<number>`). The pull request
  template lists the checklist.
- Commits: small and focused, imperative subject line in English.
- AI-assisted contributions are welcome. The contributor who opens the pull request is responsible for it, and agents
  follow [AGENTS.md](AGENTS.md).
