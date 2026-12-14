---
name: setup
description: Set up a fresh chatpop clone for local development — check Node.js and pnpm, install dependencies, create the git-ignored .dev.vars with a local session secret and the public Turnstile test key, start `pnpm dev` and confirm the app works, then run the quality checks. Use when someone clones the repository, asks how to run it locally, or local dev fails to start. Local only; never deploys.
---

# Set up chatpop locally

Goal: from a fresh clone to a working app at `http://localhost:5173` (SPA and Worker on one origin) and
green quality checks. Everything here runs on the operator's machine only.

## Never do in this skill

- Do not run `wrangler login`, `wrangler deploy`, `wrangler secret put`, or anything that touches a
  Cloudflare account, plan or DNS. Deploying is a separate step that needs the operator's explicit approval.
- Do not print, paste, commit or log the contents of `.dev.vars` (it is git-ignored). Check values with
  commands that report only whether they are set, as below.
- Do not put a real Turnstile secret or any production value in `.dev.vars` or a committed file. Local
  development uses Cloudflare's public test keys only.
- Do not change `wrangler.jsonc`, the lockfile or dependency versions to "make it work"; report the problem instead.

## 1. Check prerequisites

Run each and compare with the requirement:

```bash
node --version    # >= 22.19 (major version in .nvmrc; "engines" in package.json)
corepack --version
git --version
openssl version   # used once, to generate the local session secret
```

pnpm comes from Corepack at the exact version pinned in `package.json` (`packageManager`):

```bash
corepack enable
pnpm --version    # must equal the packageManager version in package.json
```

If Node.js is too old, ask the operator to install a newer one (for example with their version manager and
`.nvmrc`); do not install system software without asking. If `corepack enable` fails for permissions, tell
the operator instead of using `sudo`.

## 2. Install dependencies

```bash
pnpm install --frozen-lockfile
```

Dependencies are pinned to exact versions; `--frozen-lockfile` fails instead of changing the lockfile.

## 3. Create `.dev.vars`

The Worker reads local secrets from `.dev.vars` (git-ignored). Only keys listed in `secrets.required` in
`wrangler.jsonc` (`SESSION_SECRET`, `TURNSTILE_SECRET_KEY`, `PASSPORT_STAMP_SECRET`) are loaded.

```bash
test -f .dev.vars || cp .dev.vars.example .dev.vars
```

`.dev.vars.example` already sets `TURNSTILE_SECRET_KEY` to Cloudflare's public "always passes" test secret.
`SESSION_SECRET` is empty on purpose (session endpoints answer 500 until it is set), and so is
`PASSPORT_STAMP_SECRET` (chat works, but POP Passport issues no stamp until it is set). Unless a valid value
is already there, generate a random one of at least 32 characters for each without printing it: each block
removes any existing line for its key (empty, too short or formatted differently, e.g. with spaces around `=`)
and appends a fresh one, so it also works when the line is missing.

```bash
grep -q '^SESSION_SECRET=.\{32,\}$' .dev.vars || {
  s=$(openssl rand -base64 32)
  sed -i.bak '/^[[:space:]]*SESSION_SECRET[[:space:]]*=/d' .dev.vars && rm -f .dev.vars.bak
  printf '\nSESSION_SECRET=%s\n' "$s" >> .dev.vars
  unset s
}
grep -q '^PASSPORT_STAMP_SECRET=.\{32,\}$' .dev.vars || {
  s=$(openssl rand -base64 32)
  sed -i.bak '/^[[:space:]]*PASSPORT_STAMP_SECRET[[:space:]]*=/d' .dev.vars && rm -f .dev.vars.bak
  printf '\nPASSPORT_STAMP_SECRET=%s\n' "$s" >> .dev.vars
  unset s
}
```

Verify without revealing values (each line should print `1`):

```bash
grep -c '^SESSION_SECRET=.\{32,\}$' .dev.vars
grep -c '^PASSPORT_STAMP_SECRET=.\{32,\}$' .dev.vars
grep -c '^TURNSTILE_SECRET_KEY=.' .dev.vars
```

- `SESSION_SECRET` or `PASSPORT_STAMP_SECRET` prints `0`: run its block above again (it replaces whatever
  line is there). If it still prints `0`, check that `openssl rand -base64 32` works, without printing its
  output into the chat.
- One of them prints `2` or more: there are duplicate lines; run
  `sed -i.bak '/^[[:space:]]*SESSION_SECRET[[:space:]]*=/d' .dev.vars && rm -f .dev.vars.bak` (or the same
  with `PASSPORT_STAMP_SECRET`) and then its block.
- `TURNSTILE_SECRET_KEY` prints `0`: copy that line from `.dev.vars.example` (it is the public test secret):
  `grep '^TURNSTILE_SECRET_KEY=' .dev.vars.example >> .dev.vars`.

These secrets are for local development only. Deployed environments get their own secrets, set outside this
skill with the operator's approval.

## 4. Start and check the app

```bash
pnpm dev
```

It first applies any new migration in `migrations/passport` to the local database of the optional POP Passport
backup (`pnpm db:migrate:local`: a SQLite file under `.wrangler/`, never a Cloudflare database; nothing happens when
it is up to date), then starts Vite.

Run it in the background (or a separate terminal) and wait for Vite to print its local URL, normally
`http://localhost:5173`. Then:

```bash
curl -s http://localhost:5173/api/health    # {"status":"ok"}
```

In a browser at `http://localhost:5173` (use `localhost`, not a LAN IP: the Turnstile test keys are only
accepted for a development build on a loopback host):

1. The landing page shows the logo and taglines.
2. Tick the consent checkbox (terms and privacy policy), then press the start button. It runs the human
   check (the test sitekey passes automatically after a few seconds; it needs network access to Cloudflare),
   `POST /api/session` answers 201, and the waiting screen appears.
3. To see a match, open a second, separate browser session (a private window or another browser, so it has
   its own session cookie) and start there too. Both move to the chat; messages, typing and "end" work.

The dev-only component gallery is at `http://localhost:5173/?gallery`.

Stop the dev server when done.

## 5. Run the quality checks

These are what CI runs on every pull request:

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

CI also runs the end-to-end tests in a real browser. Install Chromium for Playwright once, then run them:

```bash
pnpm exec playwright install chromium
pnpm test:e2e
```

`pnpm test` includes Workers integration tests that run inside workerd; they need no `.dev.vars` or network.
`pnpm build` succeeds without a Turnstile sitekey: a production build never uses a test key, so the start
flow there reports that verification is unavailable until a real sitekey is configured at deploy time.
`pnpm preview` serves that build in workerd for a final look.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `POST /api/session` or `/api/ws` answers 500 | `SESSION_SECRET` empty or shorter than 32 characters in `.dev.vars` (step 3); restart `pnpm dev` after editing it. |
| Human check fails or never finishes | No network access to Cloudflare, or the page was opened on a non-loopback host. Use `http://localhost:5173`. |
| Dev server or build stops with `Invalid LIMITS`, `Invalid BRANDING` or a theme problem list | A setting under `src/config` or `public/assets/theme.css` was changed and is invalid; the message names the field. See the `customize` skill. |
| Port 5173 in use | Vite picks the next free port; use the URL it prints. |
| `pnpm` version mismatch or "packageManager" error | Run `corepack enable` again so the pinned version is used. |
| Worker types out of date after editing `wrangler.jsonc` | `pnpm cf-typegen` |
| `/api/passport` answers 503 and the dev log shows `passport_backup_failed` | The local Passport database is out of date, for example after pulling a migration while `pnpm dev` was running: restart `pnpm dev` (or run `pnpm db:migrate:local`). |

## Done when

- `pnpm dev` serves the app at `http://localhost:5173`, `/api/health` answers `{"status":"ok"}`, and two
  browser sessions can match and chat.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
- `.dev.vars` exists, is not tracked by git (`git status` does not list it), and its contents were never printed.
