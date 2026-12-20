import { z } from "zod";
import { describeIssues } from "./validation";

/**
 * Brand settings (plan §8.1): the service name, copy, logo and icons. Change them here only; the
 * page head (title, description, icons) is generated from this file at build time (vite.config.ts),
 * and the UI reads it through `BRANDING` / `documentTitle`. Colors are not here: they live only in
 * the theme stylesheet (src/config/theme.ts). How to rebrand: docs/customization.md.
 *
 * The default is chatpop: the name is always lowercase without an exclamation mark, and the copy,
 * logo and icons are the approved ones. Do not replace the logo without review.
 *
 * Runtime-agnostic (no DOM APIs), so the build and the Worker can import it.
 */

/** A file under `public/assets` (served at `/assets/…`), without `..` or a query. */
const AssetPath = z
  .string()
  .regex(/^\/assets\/(?!.*\.\.)[A-Za-z0-9._/-]+\.(svg|png|ico|webp)$/, "must be /assets/<file>");

/** Text that goes into the page head and the UI as plain text: no markup or control characters. */
const PlainText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
    .regex(/^[^<>\u0000-\u001F\u007F]*$/, "must be plain text without < > or control characters");

export const BrandingSchema = z.strictObject({
  /** Service name: page title, logo alt text, "<screen> | <name>" titles, copy that names it. */
  name: PlainText(32),
  /** English tagline (shown with `lang="en"`). */
  tagline: PlainText(80),
  /** Japanese tagline. */
  taglineJa: PlainText(80),
  /** Korean, Simplified Chinese and Traditional Chinese taglines (I18N-02). */
  taglineKo: PlainText(80),
  taglineZhHans: PlainText(80),
  taglineZhHant: PlainText(80),
  /** Spanish, French and Thai taglines (I18N-03). */
  taglineEs: PlainText(80),
  taglineFr: PlainText(80),
  taglineTh: PlainText(80),
  /** Name under the home screen icon (web app manifest `short_name`). */
  shortName: PlainText(12),
  /** `<meta name="description">`. */
  description: PlainText(160),
  /**
   * The public https origin the service is reached at (SHARE-01), e.g. `https://example.com`: shared by the
   * top page's share action and used for absolute link-preview URLs (`og:url`, `og:image`, `twitter:image`).
   * `null` until the production origin is fixed (#32): sharing then uses the page's own origin and the
   * previews stay root-relative. No credentials, path, query or fragment.
   */
  siteUrl: z
    .url({ protocol: /^https$/ })
    .refine((value) => {
      if (!URL.canParse(value) || /[?#]/.test(value)) return false;
      const url = new URL(value);
      return url.username === "" && url.password === "" && url.pathname === "/";
    }, "must be an https origin like https://example.com, without credentials, path, query or fragment")
    .nullable(),
  /** Public source repository (the "source code" link on the landing page). */
  repositoryUrl: z.url({ protocol: /^https$/ }),
  /**
   * Wordmark image. `width` / `height` are its intrinsic size (the SVG viewBox), for the aspect ratio.
   * `darkSrc` is the variant for dark themes (THEME-01, `scheme: "dark"`), the same size; share images and OGP
   * always use `src`.
   */
  logo: z.strictObject({
    src: AssetPath,
    darkSrc: AssetPath,
    width: z.int().min(1).max(4_000),
    height: z.int().min(1).max(4_000),
  }),
  /**
   * Favicons (SVG, ICO fallback) and the installed-app icons (PWA-01): `png` 512×512 and `png192`
   * 192×192 (the mark on its rounded tile), `maskable` 512×512 (full-bleed background, the mark inside the
   * central safe zone so Android's masks never clip it) and `appleTouch` 180×180 (full-bleed, iOS rounds it).
   * The build checks every file exists and each PNG has its size (src/config/document-head.ts).
   */
  icons: z.strictObject({
    svg: AssetPath,
    ico: AssetPath,
    png: AssetPath,
    png192: AssetPath,
    maskable: AssetPath,
    appleTouch: AssetPath,
  }),
  /** Link-preview image (Open Graph / Twitter card), 1200×630. Advertise only shipped features. */
  ogImage: AssetPath,
});

export type BrandingInput = z.input<typeof BrandingSchema>;

/** Validates brand settings and returns them unchanged, or throws. */
export function defineBranding<const T extends BrandingInput>(branding: T): T {
  const result = BrandingSchema.safeParse(branding);
  if (!result.success) {
    throw new Error(`Invalid BRANDING (src/config/branding.ts): ${describeIssues(result.error)}`);
  }
  return branding;
}

export const BRANDING = defineBranding({
  name: "chatpop",
  tagline: "No names. Just vibes.",
  taglineJa: "知らない誰かと、ちょっとだけ。",
  taglineKo: "모르는 누군가와, 잠깐만.",
  taglineZhHans: "和陌生人，聊一会儿。",
  taglineZhHant: "和陌生人，聊一下下。",
  taglineEs: "Con alguien que no conoces, solo un rato.",
  taglineFr: "Avec quelqu’un d’inconnu, juste un instant.",
  taglineTh: "คุยกับใครสักคนที่ไม่รู้จัก แค่สักพัก",
  shortName: "chatpop",
  description: "知らない誰かと、ちょっとだけ。登録不要・無料・広告なしの匿名ランダムチャット。",
  // Set to the production origin once it is fixed (#32).
  siteUrl: null,
  repositoryUrl: "https://github.com/micci184/chatpop",
  logo: { src: "/assets/logo.svg", darkSrc: "/assets/logo-dark.svg", width: 1813, height: 488 },
  icons: {
    svg: "/assets/favicon.svg",
    ico: "/assets/favicon.ico",
    png: "/assets/favicon.png",
    png192: "/assets/icon-192.png",
    maskable: "/assets/icon-maskable-512.png",
    appleTouch: "/assets/apple-touch-icon.png",
  },
  ogImage: "/assets/ogp.png",
} as const);

export type Branding = typeof BRANDING;

/** Document title of a screen: `"<screen> | <name>"`, or just the name for the landing page. */
export function documentTitle(screen?: string): string {
  return screen ? `${screen} | ${BRANDING.name}` : BRANDING.name;
}
