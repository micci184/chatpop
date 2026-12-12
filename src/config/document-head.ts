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
}

/**
 * The `<head>` tags that depend on the brand: title, description, theme color, icons and the theme
 * stylesheet. Values are HTML-escaped. Throws when the theme breaks its contract (`checkTheme`), so
 * the build fails instead of shipping a theme with missing tokens or insufficient contrast.
 */
export function renderBrandHead({ branding, theme, themeCss }: BrandHeadInput): string {
  if (
    !/^\/assets\/[A-Za-z0-9._/-]+\.css$/.test(theme.stylesheet) ||
    theme.stylesheet.includes("..")
  ) {
    throw new Error(`THEME.stylesheet must be /assets/<file>.css, got "${theme.stylesheet}"`);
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
