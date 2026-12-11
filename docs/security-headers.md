# Security headers

Status: I-22. Single source: `src/server/security/headers.ts`. Verified against the production build by
`tests/integration/routing/security-headers.test.ts` and on Worker responses by
`tests/integration/workerd/worker.test.ts`.

## Where the headers come from

chatpop is served by two layers (wrangler.jsonc, plan §4.1), and each one sets the headers for the responses it
produces:

| Responses | Produced by | Headers set by |
|---|---|---|
| SPA shell for `/`, deep client routes, `/assets/*` (hashed bundles, fonts, `public/assets`) | Workers Static Assets, without running the Worker | `_headers`, emitted into the client build by the `chatpop:security-headers` plugin in `vite.config.ts` (`renderHeadersFile()`) |
| Everything under `/api` (`/api/health`, `/api/session`, `/api/ws` rejections, JSON 404 / 500) | The Worker (`run_worker_first`) | `withSecurityHeaders(…, API_SECURITY_HEADERS)` in `src/server/index.ts`, around every response of the Hono app |
| SPA shell the asset router hands to the Worker (non-navigation requests, `vite dev`) | The Worker, from the `ASSETS` binding | `withSecurityHeaders(…, DOCUMENT_SECURITY_HEADERS)` in `src/server/index.ts` |
| Pages served by the Vite dev server (`pnpm dev`) | Vite | Relaxed development policy (below), `configureServer` in `vite.config.ts` |

`_headers` is generated, not committed, so it cannot drift from the Worker's copy. Workers Static Assets never
serve `_headers` itself (checked by the test). `101 Switching Protocols` responses are passed through untouched:
they carry the WebSocket and no document.

## Document policy (SPA shell and assets)

```
Content-Security-Policy:
  default-src 'self';
  script-src 'self' https://challenges.cloudflare.com;
  style-src 'self';
  img-src 'self';
  font-src 'self';
  connect-src 'self';
  frame-src https://challenges.cloudflare.com;
  worker-src 'none';
  object-src 'none';
  base-uri 'none';
  form-action 'self';
  frame-ancestors 'none'
```

- **No `'unsafe-inline'`, no nonces, no hashes.** `vite build` emits only external `<script src>` and
  `<link rel="stylesheet">`; Tailwind's output is one CSS file. React `style` props (e.g. the keyboard-aware
  chat layout) are applied through the CSSOM, which `style-src` does not restrict. The build-output test fails if
  `index.html` gains an inline `<script>`, `<style>`, `style=` or `on*=` attribute, a cross-origin `src`/`href`,
  or the CSS gains a `url()` outside `/assets/` or an `@import`.
- **Turnstile** (I-19, architecture.md ADR-008) needs `https://challenges.cloudflare.com` in `script-src`
  (`api.js?render=explicit`, loaded on demand) and `frame-src` (the challenge iframe). The iframe is a separate
  document with Cloudflare's own policy; nothing else of Cloudflare's runs in the page.
- **WebSocket.** `connect-src 'self'` allows `fetch('/api/…')` and the same-origin `wss://<host>/api/ws`
  (CSP Level 3 matches `ws:`/`wss:` for `'self'`), so no hostname is hard-coded.
- **Fonts** are self-hosted (docs/design-tokens.md); the build emits no `data:` URIs.
- Not set: `upgrade-insecure-requests` (everything is same-origin and HSTS covers it; it would break
  `http://localhost` previews), Trusted Types (not verified with Turnstile's script; revisit separately).

## Headers on every response

| Header | Value | Why |
|---|---|---|
| `Strict-Transport-Security` | `max-age=31536000` | HTTPS only for a year. Browsers ignore HSTS received over plain HTTP (RFC 6797 §8.1), so it only takes effect on the deployed HTTPS origin and never pins `localhost`. `includeSubDomains` / `preload` bind the operator's whole domain and are left to I-32. |
| `X-Content-Type-Options` | `nosniff` | No MIME sniffing of JSON or assets. |
| `Referrer-Policy` | `strict-origin` | Only the origin leaves the site, and only over HTTPS. Not `no-referrer`: Turnstile checks the embedding hostname. |
| `Permissions-Policy` | `accelerometer=(), autoplay=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=()` | Powerful features chatpop never uses, denied for the page and every frame. Only names browsers recognise (unknown ones are console errors). |
| `Cross-Origin-Opener-Policy` | `same-origin` | No cross-origin window keeps a handle on the app. |
| `Cross-Origin-Resource-Policy` | `same-origin` | Other sites cannot embed chatpop's responses. |
| `X-Frame-Options` | `DENY` | Legacy companion of `frame-ancestors 'none'`. |

## API policy (`/api/*`)

The headers above plus `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none';
form-action 'none'` (JSON is never a document) and `Cache-Control: no-store` on every response, including 404,
500 and WebSocket upgrade rejections.

## Development (`pnpm dev`)

Vite serves `index.html` with an inline React Refresh preamble and injects CSS as `<style>` elements, so the dev
policy (`devDocumentHeaders()`) adds `'unsafe-inline'` to `script-src` and `style-src`; every other directive is
the production one, so a new external resource fails in development as it would in production. It is never
shipped: the Worker picks it only behind `import.meta.env.DEV`, which `vite build` folds to `false`, and `_headers`
is generated from the production policy. The build-output test checks that neither the Worker bundle nor
`_headers` contains `unsafe-inline`.

## Changing the policy

1. Edit `src/server/security/headers.ts` (never a hand-written `_headers`).
2. `pnpm test` (header assertions run against a fresh production build).
3. Check in a browser that the landing page, the Turnstile widget and a chat produce no CSP violation in the
   console: `NODE_ENV=development pnpm build && pnpm preview` serves the strict `_headers` policy with the
   Turnstile test sitekey (and the `/?gallery`); a plain `pnpm build` refuses test sitekeys.
