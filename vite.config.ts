import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  bundledData,
  productionPackages,
  renderThirdPartyNotices,
} from "./scripts/third-party-licenses.ts";
import { BRANDING } from "./src/config/branding";
import { injectBrandHead, renderWebManifest, WEB_MANIFEST_PATH } from "./src/config/document-head";
import { checkTheme, THEME } from "./src/config/theme";
import { devDocumentHeaders } from "./src/server/security/dev-headers";
import { renderHeadersFile } from "./src/server/security/headers";

/**
 * Security headers (I-22, docs/security-headers.md), all generated from src/server/security/headers.ts:
 * - build: emits `_headers` into the client output, which Workers Static Assets apply to every response
 *   they serve without running the Worker (the SPA shell and assets);
 * - dev server: the relaxed development policy (`'unsafe-inline'` for Vite's HMR preamble and injected
 *   styles) on responses Vite serves itself. It is never part of a build.
 */
function securityHeaders(): Plugin {
  return {
    name: "chatpop:security-headers",
    configureServer(server) {
      const headers = devDocumentHeaders();
      server.middlewares.use((_req, res, next) => {
        for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
        next();
      });
    },
    generateBundle() {
      if (this.environment.name !== "client") return;
      this.emitFile({ type: "asset", fileName: "_headers", source: renderHeadersFile() });
    },
  };
}

/**
 * Third-party license notices (I-29, docs/licenses.md): the build emits `THIRD_PARTY_LICENSES.txt` into the
 * client output, with the license text of every production dependency, because minification drops the
 * packages' own notices, and the notices of the data generated from CLDR and Wikidata (GEO-01). It is served with the SPA like any static asset.
 */
function thirdPartyNotices(): Plugin {
  return {
    name: "chatpop:third-party-notices",
    generateBundle() {
      if (this.environment.name !== "client") return;
      const root = fileURLToPath(new URL(".", import.meta.url));
      this.emitFile({
        type: "asset",
        fileName: "THIRD_PARTY_LICENSES.txt",
        source: renderThirdPartyNotices(productionPackages(root), bundledData(root)),
      });
    },
  };
}

/**
 * Brand and theme (I-25, docs/customization.md): fills index.html's head from src/config/branding.ts
 * and src/config/theme.ts, after checking the theme stylesheet (tokens, WCAG 2.2 AA contrast) and that
 * the logo and icons exist under public/. A theme or brand file that breaks this fails the dev server
 * and the build.
 */
function brandHead(): Plugin {
  return {
    name: "chatpop:brand-head",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const publicFile = (path: string) =>
          fileURLToPath(new URL(`./public${path}`, import.meta.url));
        const readAsset = (path: string) => {
          const file = publicFile(path);
          return existsSync(file) ? readFileSync(file, "latin1") : null;
        };
        const themeCss = readFileSync(publicFile(THEME.stylesheet), "utf8");
        return injectBrandHead(html, { branding: BRANDING, theme: THEME, themeCss, readAsset });
      },
    },
  };
}

/**
 * Web app manifest (PWA-01, docs/customization.md): generated from src/config/branding.ts and the theme's
 * colors. The build emits it into the client output; the dev server answers it from memory.
 */
function webManifest(): Plugin {
  const render = () => {
    const css = readFileSync(
      fileURLToPath(new URL(`./public${THEME.stylesheet}`, import.meta.url)),
      "utf8",
    );
    const { colors } = checkTheme(css);
    const theme = colors[THEME.themeColorToken as keyof typeof colors];
    if (!theme || !colors.background) throw new Error("The theme has no colors for the manifest");
    return renderWebManifest(BRANDING, { theme, background: colors.background });
  };
  return {
    name: "chatpop:web-manifest",
    configureServer(server) {
      server.middlewares.use(WEB_MANIFEST_PATH, (_req, res) => {
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(render());
      });
    },
    generateBundle() {
      if (this.environment.name !== "client") return;
      this.emitFile({ type: "asset", fileName: WEB_MANIFEST_PATH.slice(1), source: render() });
    },
  };
}

// The Cloudflare plugin runs the Worker in workerd during `vite dev`,
// so the SPA and the API share one origin locally as they do in production.
export default defineConfig(({ command }) => ({
  // Only the dev server's Worker may pick the relaxed policy (src/server/index.ts). Keyed on the command,
  // not on the mode or NODE_ENV, so no build can ever ship it.
  define: { __CHATPOP_DEV_SERVER__: JSON.stringify(command === "serve") },
  plugins: [
    brandHead(),
    react(),
    tailwindcss(),
    cloudflare(),
    securityHeaders(),
    webManifest(),
    thirdPartyNotices(),
  ],
  build: {
    // The CSP allows images from 'self' only (src/server/security/headers.ts): flag SVGs (UI-08) are
    // always emitted as files, never inlined as `data:` URLs. Other assets keep Vite's default.
    assetsInlineLimit: (file: string) => (file.includes("/flag-icons/") ? false : undefined),
  },
}));
