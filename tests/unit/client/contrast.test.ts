import { describe, expect, it } from "vitest";
import doc from "../../../docs/design-tokens.md?raw";
import theme from "../../../public/assets/theme.css?raw";
import {
  type ColorToken,
  checkTheme,
  contrastRatio,
  MIN_NON_TEXT_CONTRAST,
  MIN_TEXT_CONTRAST,
  NON_TEXT_CONTRAST_PAIRS,
  TEXT_CONTRAST_PAIRS,
} from "../../../src/config/theme";

/*
 * Contrast of the token pairs the screens use (WCAG 2.2 AA), computed from the single source of the
 * colors, public/assets/theme.css, with the pairs and checker of src/config/theme.ts (which the build
 * also runs), and compared with the table in docs/design-tokens.md. Component tests run in happy-dom,
 * where axe cannot compute colors; the screens were also checked with axe's `color-contrast` rule in a
 * browser (docs/accessibility.md).
 */

const { colors, problems } = checkTheme(theme);

function ratio(fg: string, bg: string): number {
  const a = colors[fg as ColorToken];
  const b = colors[bg as ColorToken];
  if (!a || !b) throw new Error(`${fg} / ${bg} is not a resolvable theme color`);
  return contrastRatio(a, b);
}

describe("contrast of token pairs in use", () => {
  it("the default theme passes the theme contract", () => {
    expect(problems).toEqual([]);
  });

  it.each(TEXT_CONTRAST_PAIRS)("text %s on %s ≥ 4.5:1 (%s)", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it.each(NON_TEXT_CONTRAST_PAIRS)("non-text %s on %s ≥ 3:1 (%s)", (fg, bg) => {
    // `border` = muted and `focus` = primary (theme.css derived roles).
    expect(theme).toMatch(/--color-border:\s*var\(--color-muted\)/);
    expect(theme).toMatch(/--color-focus:\s*var\(--color-primary\)/);
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(MIN_NON_TEXT_CONTRAST);
  });

  it("matches the ratios documented in docs/design-tokens.md", () => {
    const rows = [...doc.matchAll(/^\| ([a-z-]+)(?: \([^)]*\))? \| ([a-z-]+) \| ([\d.]+) \|/gm)];
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const [, fg = "", bg = "", documented = ""] of rows) {
      expect(ratio(fg, bg).toFixed(2), `${fg} on ${bg}`).toBe(documented);
    }
  });
});
