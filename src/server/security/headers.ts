import { TURNSTILE_ORIGIN } from "../../shared/turnstile";

/**
 * Security response headers (I-22, docs/security-headers.md). Single source of truth for
 * - responses the Worker produces (the API under `/api`, and the SPA shell when the asset router hands a
 *   request to the Worker): applied by {@link withSecurityHeaders} in src/server/index.ts;
 * - responses Workers Static Assets serve without running the Worker (the SPA shell, hashed assets,
 *   `public/assets`): the `_headers` file emitted into the client build by vite.config.ts from
 *   {@link renderHeadersFile};
 * - the Vite dev server (`pnpm dev`): the relaxed policy of ./dev-headers.ts, which only vite.config.ts
 *   imports, so no Worker bundle contains it.
 *
 * Runtime-agnostic (no Worker or Node APIs) so vite.config.ts can import it.
 */

export type HeaderMap = Readonly<Record<string, string>>;

export function csp(directives: Readonly<Record<string, readonly string[]>>): string {
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(" "))
    .join("; ");
}

/**
 * CSP for HTML documents (the SPA shell and everything else Static Assets serve).
 *
 * - Scripts and styles come only from this origin; the production build has no inline `<script>`, `<style>`
 *   or `style` attributes in its HTML (checked by tests/integration/routing/security-headers.test.ts).
 *   React's `style` props are applied through the CSSOM, which `style-src` does not restrict.
 * - Turnstile (I-19) needs its origin in `script-src` (api.js) and `frame-src` (the challenge iframe).
 * - `connect-src 'self'` covers `fetch('/api/…')` and the same-origin WebSocket `wss://<host>/api/ws`
 *   (CSP Level 3: `'self'` matches the `ws:`/`wss:` scheme of the page's own host).
 * - Fonts are self-hosted (docs/design-tokens.md); no `data:` URIs are emitted by the build.
 */
export const DOCUMENT_CSP_DIRECTIVES = {
  "default-src": ["'self'"],
  "script-src": ["'self'", TURNSTILE_ORIGIN],
  "style-src": ["'self'"],
  "img-src": ["'self'"],
  "font-src": ["'self'"],
  "connect-src": ["'self'"],
  "frame-src": [TURNSTILE_ORIGIN],
  "worker-src": ["'none'"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
} as const satisfies Record<string, readonly string[]>;

/** CSP for API responses (JSON, never rendered as a document): nothing may load or frame them. */
export const API_CSP =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/**
 * Powerful features chatpop never uses, denied for the page and every frame, including Turnstile's
 * challenge iframe. Kept to features a challenge has no reason to use: `autoplay` and the motion sensors
 * (`accelerometer`, `gyroscope`, `magnetometer`) are deliberately not denied, so Turnstile's iframe keeps
 * whatever its `allow` attribute requests. Only names browsers recognise (unknown ones are console
 * errors). TODO(I-32): confirm with the real sitekey in a browser before deploy (docs/security-headers.md).
 */
const PERMISSIONS_POLICY = [
  "camera",
  "display-capture",
  "geolocation",
  "microphone",
  "midi",
  "payment",
  "usb",
]
  .map((feature) => `${feature}=()`)
  .join(", ");

/** Headers on every response, documents and API alike. */
export const COMMON_SECURITY_HEADERS: HeaderMap = {
  // Browsers ignore HSTS received over plain HTTP (RFC 6797 §8.1), so local `http://localhost` is
  // unaffected; it takes effect only on the deployed HTTPS origin. No `includeSubDomains` / `preload`:
  // those bind the operator's whole domain and are an operator decision (I-32).
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  // Turnstile checks the embedding hostname; `strict-origin` sends only the origin, and only over HTTPS.
  "Referrer-Policy": "strict-origin",
  "Permissions-Policy": PERMISSIONS_POLICY,
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Frame-Options": "DENY",
};

/** Headers for documents and static assets in production (`pnpm build` / `pnpm preview` / deploy). */
export const DOCUMENT_SECURITY_HEADERS: HeaderMap = {
  "Content-Security-Policy": csp(DOCUMENT_CSP_DIRECTIVES),
  ...COMMON_SECURITY_HEADERS,
};

/** Headers for every response under `/api` (JSON bodies, upgrade rejections). */
export const API_SECURITY_HEADERS: HeaderMap = {
  "Content-Security-Policy": API_CSP,
  ...COMMON_SECURITY_HEADERS,
  "Cache-Control": "no-store",
};

/**
 * `headers` added to `response` (existing values of the same names are replaced). Responses whose headers
 * are immutable (e.g. from `fetch` or a binding) are copied first. `101 Switching Protocols` responses
 * carry a WebSocket and are returned untouched.
 */
export function withSecurityHeaders(response: Response, headers: HeaderMap): Response {
  if (response.status === 101) return response;
  const copy = new Response(response.body, response);
  for (const [name, value] of Object.entries(headers)) copy.headers.set(name, value);
  return copy;
}

/** Contents of the built `_headers` file (Workers Static Assets "Custom headers" syntax). */
export function renderHeadersFile(): string {
  const lines = [
    "# Security headers for responses served by Workers Static Assets (SPA shell and assets).",
    "# Generated at build time from src/server/security/headers.ts.",
    "/*",
    ...Object.entries(DOCUMENT_SECURITY_HEADERS).map(([name, value]) => `  ${name}: ${value}`),
  ];
  return `${lines.join("\n")}\n`;
}
