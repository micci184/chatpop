import type { BrandingInput } from "./branding";
import { checkTheme } from "./theme";

/** Placeholder in index.html that the build replaces with the brand tags. */
export const BRAND_HEAD_MARKER = "<!-- chatpop:brand-head -->";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface BrandHeadInput {
  branding: BrandingInput;
  theme: { stylesheet: string; themeColorToken: string };
  /** Contents of the theme stylesheet. */
  themeCss: string;
  /**
   * Reads a brand asset by its served path (`/assets/…`, i.e. a file under `public/`): its text, or
   * null when the file does not exist. When given, the logo and icons must exist and an SVG logo's
   * viewBox must match `logo.width` / `logo.height`. The build always passes it (vite.config.ts).
   */
  readAsset?: ((path: string) => string | null) | undefined;
}

/**
 * Problems with the brand's files: a logo or icon that does not exist (a typo would otherwise build
 * fine and break the `<img>` / favicon in production), or an SVG logo whose viewBox size differs from
 * `logo.width` / `logo.height` (the rendered aspect ratio would be wrong).
 */
export function checkBrandAssets(
  branding: BrandingInput,
  readAsset: (path: string) => string | null,
): string[] {
  const problems: string[] = [];
  const files: [string, string][] = [
    ["logo.src", branding.logo.src],
    ["icons.svg", branding.icons.svg],
    ["icons.ico", branding.icons.ico],
    ["icons.png", branding.icons.png],
    ["ogImage", branding.ogImage],
  ];
  for (const [field, path] of files) {
    const content = readAsset(path);
    if (content === null) {
      problems.push(`BRANDING.${field}: ${path} does not exist under public/`);
      continue;
    }
    if (field === "logo.src" && path.endsWith(".svg")) {
      const viewBox = /<svg\b[^>]*\bviewBox="([^"]+)"/.exec(content)?.[1];
      const [, , width, height] = (viewBox ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (width !== branding.logo.width || height !== branding.logo.height) {
        problems.push(
          `BRANDING.logo: width/height ${branding.logo.width}×${branding.logo.height} do not match ` +
            `the SVG viewBox ${viewBox ?? "(none)"}`,
        );
      }
    }
  }
  return problems;
}

/**
 * The `<head>` tags that depend on the brand: title, description, theme color, icons and the theme
 * stylesheet. Values are HTML-escaped. Throws when the theme breaks its contract (`checkTheme`) or a
 * brand file is missing (`checkBrandAssets`), so the build fails instead of shipping a theme with
 * missing tokens or insufficient contrast, or a broken logo / favicon.
 */
export function renderBrandHead({ branding, theme, themeCss, readAsset }: BrandHeadInput): string {
  if (
    !/^\/assets\/[A-Za-z0-9._/-]+\.css$/.test(theme.stylesheet) ||
    theme.stylesheet.includes("..")
  ) {
    throw new Error(`THEME.stylesheet must be /assets/<file>.css, got "${theme.stylesheet}"`);
  }
  if (readAsset) {
    const assetProblems = checkBrandAssets(branding, readAsset);
    if (assetProblems.length > 0) {
      throw new Error(
        `Brand assets are invalid:\n- ${assetProblems.join("\n- ")}\nSee docs/customization.md.`,
      );
    }
  }
  const report = checkTheme(themeCss);
  if (report.problems.length > 0) {
    throw new Error(
      `Theme ${theme.stylesheet} cannot be used:\n- ${report.problems.join("\n- ")}\n` +
        "See docs/customization.md.",
    );
  }
  const themeColor = report.colors[theme.themeColorToken as keyof typeof report.colors];
  if (!themeColor) {
    throw new Error(`THEME.themeColorToken "${theme.themeColorToken}" is not a theme color`);
  }
  const attr = escapeHtml;
  return [
    `<meta name="theme-color" content="${attr(themeColor)}" />`,
    `<meta name="description" content="${attr(branding.description)}" />`,
    `<link rel="icon" href="${attr(branding.icons.svg)}" type="image/svg+xml" />`,
    `<link rel="icon" href="${attr(branding.icons.ico)}" sizes="any" />`,
    `<link rel="apple-touch-icon" href="${attr(branding.icons.png)}" />`,
    `<link rel="stylesheet" href="${attr(theme.stylesheet)}" />`,
    // Root-relative: set an absolute URL once the production origin is fixed (#32).
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${attr(branding.name)}" />`,
    `<meta property="og:description" content="${attr(branding.description)}" />`,
    `<meta property="og:image" content="${attr(branding.ogImage)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<title>${escapeHtml(branding.name)}</title>`,
  ].join("\n    ");
}

/** Replaces the marker in index.html with the brand tags; throws if the marker is missing. */
export function injectBrandHead(html: string, input: BrandHeadInput): string {
  if (!html.includes(BRAND_HEAD_MARKER)) {
    throw new Error(`index.html must contain ${BRAND_HEAD_MARKER}`);
  }
  return html.replace(BRAND_HEAD_MARKER, renderBrandHead(input));
}
