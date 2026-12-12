<!-- Public repository: no secrets, environment identifiers (account ids, hostnames, real sitekeys),
real conversations or vulnerability details in this description. Security fixes are described neutrally. -->

Closes #

## What changed and why

## How it was tested

## Checklist

- [ ] One issue per pull request; no unrelated changes
- [ ] `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm check:deploy`, `pnpm test` and `pnpm build` pass
- [ ] `pnpm test:e2e` passes, if the change touches the UI, the Worker or the protocol
- [ ] No message bodies, tokens, cookies, secrets or raw IPs are logged or stored
- [ ] Docs and Agent Skills (`.claude/skills`) are updated if commands, settings or behaviour changed
- [ ] New or upgraded dependencies are pinned and recorded with their reason and license in `docs/dependencies.md`
      (production dependencies also in `docs/licenses.md`)
