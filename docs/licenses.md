# Licenses

chatpop is released under the [MIT License](../LICENSE) (copyright "chatpop contributors"). This page lists what is
redistributed with it under other terms, and what a deployment loads from elsewhere (I-29).
`tests/unit/oss-docs.test.ts` checks the tables against `package.json` and the installed packages.

## Bundled into the SPA or the Worker

Every production dependency (and its production dependencies) ends up in the built SPA or Worker, so its license
travels with every deployment. Their license texts ship inside the packages (`node_modules/<package>/LICENSE`).

| Package | Version | License | Via | Used for |
|---|---|---|---|---|
| react | 19.3.1 | MIT | | SPA |
| react-dom | 19.3.1 | MIT | | SPA |
| scheduler | 0.28.0 | MIT | react-dom | SPA (React internals) |
| hono | 5.0.0 | MIT | | Worker HTTP routing |
| zod | 4.6.7 | MIT | | Protocol schemas in the SPA and the Worker |
| @fontsource/nunito | 5.3.1 | OFL-1.1 | | The Nunito 800 font file (Latin subset), self-hosted |

**Nunito** is licensed under the SIL Open Font License 1.1: it may be bundled and redistributed with the software, but
not sold on its own, and the license must accompany it (it is in the package). Details: `docs/design-tokens.md`.

Development tools (Vite, Wrangler, Vitest, Playwright, Biome, TypeScript and others in `devDependencies`) are not
redistributed in a build. Their versions and the reasons for them are in [dependencies.md](dependencies.md); a new or
upgraded dependency records its license there.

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
