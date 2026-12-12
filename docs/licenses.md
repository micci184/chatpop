# Licenses

chatpop is released under the [MIT License](../LICENSE) (copyright "chatpop contributors"). This page lists what is
redistributed with it under other terms, and what a deployment loads from elsewhere (I-29).
`tests/unit/oss-docs.test.ts` checks that the table below is exactly the production dependency closure, with the
installed versions and licenses.

## Bundled into the SPA or the Worker

Every production dependency (and, recursively, its production dependencies) ends up in the built SPA or Worker.
The build minifies the code and does not keep the packages' license comments, so it ships the notices separately:
`pnpm build` writes `THIRD_PARTY_LICENSES.txt` into the client output (`dist/client`), with the full license text of
every package below, and every deployment serves it at `/THIRD_PARTY_LICENSES.txt` next to the SPA. It is generated
from the installed packages (`scripts/third-party-licenses.ts`), so it cannot drift from what was built.

| Package | Version | License | Via | Used for |
|---|---|---|---|---|
| react | 19.3.1 | MIT | | SPA |
| react-dom | 19.3.1 | MIT | | SPA |
| scheduler | 0.28.0 | MIT | react-dom | SPA (React internals) |
| hono | 5.0.0 | MIT | | Worker HTTP routing |
| zod | 4.6.7 | MIT | | Protocol schemas in the SPA and the Worker |
| @fontsource/nunito | 5.3.1 | OFL-1.1 | | The Nunito 800 font file (Latin subset), self-hosted |

**Nunito** is licensed under the SIL Open Font License 1.1: it may be bundled and redistributed with the software, but
not sold on its own, and the license must accompany it (it is in `THIRD_PARTY_LICENSES.txt`). Details: `docs/design-tokens.md`.

Development tools (Vite, Wrangler, Vitest, Playwright, Biome, TypeScript and others in `devDependencies`) are not
redistributed in a build.

**Adding or upgrading a dependency:** record its version, reason and license in [dependencies.md](dependencies.md)
(every dependency); if it is a production dependency, also add it, and any new production dependency it brings, to
the table above. The test fails until the table matches.

## Loaded at runtime, not redistributed

- **Cloudflare Turnstile**: the SPA loads Cloudflare's script from `challenges.cloudflare.com`, as Cloudflare
  requires (not bundled). Its use is governed by Cloudflare's terms for the operator's account.
- **Cloudflare Workers, Durable Objects and Static Assets**: the platform a deployment runs on, under the operator's
  own Cloudflare agreement.

## Brand assets

The chatpop logo, favicons and theme in `public/assets` are original work of the project and are covered by the
repository's MIT License. The license covers copyright only; it is not a trademark license. The name "chatpop" has not
been cleared as a trademark (an operator check before public launch). If you run your own public instance, use your
own name and logo ([customization.md](customization.md)).
