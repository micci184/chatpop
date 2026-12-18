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
| hono | 5.0.1 | MIT | | Worker HTTP routing |
| zod | 4.6.7 | MIT | | Protocol schemas in the SPA and the Worker |
| @fontsource/nunito | 5.3.1 | OFL-1.1 | | The Nunito 800 font file (Latin subset), self-hosted |
| lucide-react | 1.90.0 | ISC | | POP reaction icons (`ThumbsUp`, `Heart`, `Zap`), the chat header's `Shuffle`, the country search (`Check`, `ChevronDown`, `X`), the legal pages' `ArrowLeft` |
| flag-icons | 7.8.0 | MIT | | Country flags in the chat header and the country search on the top screen (SVG files, self-hosted) |

**Nunito** is licensed under the SIL Open Font License 1.1: it may be bundled and redistributed with the software, but
not sold on its own, and the license must accompany it (it is in `THIRD_PARTY_LICENSES.txt`). Details: `docs/design-tokens.md`.

Development tools (Vite, Wrangler, Vitest, Playwright, Biome, TypeScript and others in `devDependencies`) are not
redistributed in a build.

### Data

The country and subdivision dataset (`src/shared/geo/generated/`, GEO-01) is generated at development time from
the sources below and shipped in the build; `THIRD_PARTY_LICENSES.txt` carries their notices too. Sources, versions
and the update procedure: [geo-data.md](geo-data.md).

| Data | License | Used for |
|---|---|---|
| Unicode CLDR 49.0.0 (cldr-core, cldr-subdivisions-full) | Unicode-3.0 | Country and subdivision codes and English subdivision names |
| Wikidata | CC0-1.0 | Subdivision names in Japanese, Korean, Chinese, Spanish, French and Thai |

The CLDR packages themselves are `devDependencies` (the generator reads them); the Unicode-3.0 license permits
redistributing the data with its copyright and permission notice, which is why the notice ships with the build.

**Adding or upgrading a dependency:** record its version, reason and license in [dependencies.md](dependencies.md)
(every dependency); if it is a production dependency, also add it, and any new production dependency it brings, to
the table above. The test fails until the table matches.

## Loaded at runtime, not redistributed

- **Cloudflare Turnstile**: the SPA loads Cloudflare's script from `challenges.cloudflare.com`, as Cloudflare
  requires (not bundled). Its use is governed by Cloudflare's terms for the operator's account.
- **Cloudflare Workers, Durable Objects and Static Assets**: the platform a deployment runs on, under the operator's
  own Cloudflare agreement.

## Brand assets

The chatpop brand assets are original work of the project and are covered by the repository's MIT License:

| File | What it is | Used by |
|---|---|---|
| `public/assets/logo.svg`, `logo-dark.svg` | The wordmark with the lime burst, as SVG paths (no font file); the dark variant for charcoal backgrounds (not used by the app today) | Landing, legal pages, README |
| `public/assets/favicon.svg`, `favicon.ico`, `favicon.png` | The speech-bubble mark with the burst | Browser tab, home screen icon; the end / error status mark is drawn from it |
| `public/assets/ogp.png` | 1200 × 630 share image: logo, tagline, "登録不要・無料・広告なし" and an illustrative phone mock-up | `og:image` (with `twitter:card`) |
| `public/assets/theme.css` | The Acid Green color, shape, type and motion tokens | Every screen |
| `docs/brand-preview.png` | Logo, tagline and palette for review | Docs only (not served) |

The logo is a vector traced from an approved design draft and contains no third-party font or artwork. `docs/ui-reference.png`
is a direction image for the UI renewal, not an asset: it is not served and shows features that do not exist (see
design-guidelines.md). The license covers copyright only; it is not a trademark license. The name "chatpop" has not
been cleared as a trademark (an operator check before public launch). If you run your own public instance, use your
own name and logo ([customization.md](customization.md)).
