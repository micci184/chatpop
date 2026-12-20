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
| SPA shell the asset router hands to the Worker (e.g. non-navigation requests) | The Worker, from the `ASSETS` binding | `withSecurityHeaders(…, DOCUMENT_SECURITY_HEADERS)` in `src/server/index.ts` (left alone only in the dev server's Worker, see Development) |
| Pages served by the Vite dev server (`pnpm dev`) | Vite | Relaxed development policy (below), `configureServer` in `vite.config.ts` from `src/server/security/dev-headers.ts` |

`_headers` is generated, not committed, so it cannot drift from the Worker's copy. Workers Static Assets never
serve `_headers` itself (checked by the test). `101 Switching Protocols` responses are passed through untouched:
they carry the WebSocket and no document.

## Document policy (SPA shell and assets)

Sharing chatpop from the top page (SHARE-01) needs no change: the "Post on X" action is a plain link that opens
`https://x.com/intent/post` in a new tab (`rel="noopener noreferrer"`), a navigation the policy does not govern;
no script, iframe, image or request goes to X or any other third party, and Web Share and the clipboard are
browser APIs.

The web app manifest (`/manifest.webmanifest`, PWA-01) loads under `default-src 'self'` (no `manifest-src` needed).
There is no Service Worker: Chromium finds the app installable without one (checked in `tests/e2e/pwa.spec.ts`), so
`worker-src` stays `'none'` and nothing can cache pages, `/api` responses, cookies or chat text.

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

The device-theme script (THEME-01, `/assets/theme-init.js`) is a classic same-origin script in the head, allowed by
`script-src 'self'`; it sets `data-theme` before the first paint, so no inline script and no hash were added.

## Headers on every response

| Header | Value | Why |
|---|---|---|
| `Strict-Transport-Security` | `max-age=31536000` | HTTPS only for a year. Browsers ignore HSTS received over plain HTTP (RFC 6797 §8.1), so it only takes effect on the deployed HTTPS origin and never pins `localhost`. `includeSubDomains` / `preload` bind the operator's whole domain and are left to I-32. |
| `X-Content-Type-Options` | `nosniff` | No MIME sniffing of JSON or assets. |
| `Referrer-Policy` | `strict-origin` | Only the origin leaves the site, and only over HTTPS. Not `no-referrer`: Turnstile checks the embedding hostname. |
| `Permissions-Policy` | `camera=(), display-capture=(), geolocation=(), microphone=(), midi=(), payment=(), usb=()` | Powerful features chatpop never uses, denied for the page and every frame, including Turnstile's challenge iframe. `autoplay` and the motion sensors are deliberately not denied, so whatever the iframe's `allow` attribute requests stays available. Only names browsers recognise (unknown ones are console errors). |
| `Cross-Origin-Opener-Policy` | `same-origin` | No cross-origin window keeps a handle on the app. |
| `Cross-Origin-Resource-Policy` | `same-origin` | Other sites cannot embed chatpop's responses. |
| `X-Frame-Options` | `DENY` | Legacy companion of `frame-ancestors 'none'`. |

## API policy (`/api/*`)

The headers above plus `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none';
form-action 'none'` (JSON is never a document) and `Cache-Control: no-store` on every response, including 404,
500 and WebSocket upgrade rejections. One exception: a successful `GET /api/online` (PRESENCE-01) is public and the
same for everyone, so it carries `Cache-Control: public, max-age=30` instead; its errors stay `no-store`
(docs/protocol.md §2).

## Development (`pnpm dev`)

Vite serves `index.html` with an inline React Refresh preamble and injects CSS as `<style>` elements, so the dev
policy (`devDocumentHeaders()` in `src/server/security/dev-headers.ts`) adds `'unsafe-inline'` to `script-src`
and `style-src`; every other directive is the production one, so a new external resource fails in development as
it would in production.

It is never shipped, whatever the build mode:

- Only `vite.config.ts` imports `dev-headers.ts` (the dev-server middleware sets it); the Worker never does.
- In the dev server's Worker the SPA shell from `ASSETS` is passed through without document headers, so the
  middleware's dev policy stays. That branch is gated on `__CHATPOP_DEV_SERVER__`, which `vite.config.ts` defines
  as `command === "serve"`, not on `import.meta.env.DEV`: Vite derives `DEV` from `NODE_ENV`, so a
  `NODE_ENV=development vite build` would otherwise ship the dev branch.
- `_headers` is generated from the production policy.

The build-output test builds with `NODE_ENV=production` and with `NODE_ENV=development` and checks that neither
Worker bundle nor `_headers` contains `unsafe-inline`.

## Changing the policy

1. Edit `src/server/security/headers.ts` (never a hand-written `_headers`).
2. `pnpm test` (header assertions run against a fresh production build).
3. Check in a browser that the landing page, the Turnstile widget and a chat produce no CSP violation in the
   console: `NODE_ENV=development pnpm build && pnpm preview` serves the production headers with the Turnstile
   test sitekey (and the `/?gallery`); a plain `pnpm build` refuses test sitekeys. To see the interactive
   widget, add `VITE_TURNSTILE_SITE_KEY=3x00000000000000000000FF` (Cloudflare's "forces an interactive
   challenge" test sitekey).

## Verified so far, and what is left before deploy

Verified in a browser (I-22): with the test sitekeys ("always passes" and "forces an interactive challenge") the
widget renders and `POST /api/session` succeeds with zero CSP or Permissions-Policy messages in the console. The
challenge iframe lives in a closed shadow root, so its `allow` attribute could not be inspected.

TODO(I-32), before the first deploy:

- **Real-sitekey browser check.** Test sitekeys may not exercise everything the production challenge does.
  With the real sitekey on the deployed hostname, check the console for CSP violations (in particular
  `worker-src 'none'`) and Permissions-Policy messages from the Turnstile iframe; relax only what it needs.
- **Long-term caching of hashed assets.** Add `Cache-Control: public, max-age=31536000, immutable` for the
  content-hashed files under `/assets/*` (not for `public/assets`, whose names are stable, and never for
  `index.html`), as a separate `_headers` rule generated from `headers.ts`.
- **HSTS on preview hosts.** HSTS is sent on every HTTPS host that serves the Worker, including `*.workers.dev`
  and preview URLs (unless those are disabled, I-32); with no `includeSubDomains` it affects only that exact host.
  `includeSubDomains` / `preload` stay off without the operator's approval.
