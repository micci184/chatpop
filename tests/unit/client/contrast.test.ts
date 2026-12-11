import { describe, expect, it } from "vitest";
import doc from "../../../docs/design-tokens.md?raw";
import theme from "../../../public/assets/theme.css?raw";

/*
 * Contrast of the token pairs the screens use (WCAG 2.2 AA), computed from the single source of the
 * colors, public/assets/theme.css, and compared with the table in docs/design-tokens.md. Component
 * tests run in happy-dom, where axe cannot compute colors; the screens were also checked with axe's
 * `color-contrast` rule in a browser (docs/accessibility.md).
 */

function token(name: string): string {
  const value = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(theme)?.[1];
  if (!value) throw new Error(`--color-${name} is not a hex color in theme.css`);
  return value;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(fg: string, bg: string): number {
  const [a, b] = [luminance(token(fg)), luminance(token(bg))].sort((x, y) => y - x);
  return ((a ?? 0) + 0.05) / ((b ?? 0) + 0.05);
}

/** Text pairs used on the screens (normal-size text needs 4.5:1). */
const TEXT_PAIRS: [fg: string, bg: string, where: string][] = [
  ["on-primary", "primary", "primary CTA, own bubble"],
  ["on-primary", "danger", "danger button"],
  ["primary", "background", "headings, ghost buttons and links on pink"],
  ["primary", "surface", "card / dialog titles, secondary buttons, chat menu"],
  ["primary", "accent", "headings and ghost buttons on the waiting screen, hover fills"],
  ["text", "background", "body text on pink"],
  ["text", "surface", "card, dialog, chat and input text"],
  ["text", "accent", "partner bubble, waiting body text, safety notice"],
  ["muted", "surface", "hints, placeholders, message status, counter"],
  ["danger", "surface", "field / send errors, failed safety status"],
];

/** Non-text pairs (UI component boundaries, focus ring, icons) need 3:1. */
const NON_TEXT_PAIRS: [fg: string, bg: string, where: string][] = [
  ["border", "surface", "input and composer borders"],
  ["focus", "background", "focus ring on pink"],
  ["focus", "surface", "focus ring on cards, dialogs, chat"],
  ["focus", "accent", "focus ring on the waiting screen"],
  ["danger", "accent", "report flag icon on the menu hover fill"],
];

describe("contrast of token pairs in use", () => {
  it.each(TEXT_PAIRS)("text %s on %s ≥ 4.5:1 (%s)", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NON_TEXT_PAIRS)("non-text %s on %s ≥ 3:1 (%s)", (fg, bg) => {
    const color = (name: string) =>
      name === "border" ? "muted" : name === "focus" ? "primary" : name;
    // `border` = muted and `focus` = primary (theme.css derived roles).
    expect(theme).toMatch(/--color-border:\s*var\(--color-muted\)/);
    expect(theme).toMatch(/--color-focus:\s*var\(--color-primary\)/);
    expect(ratio(color(fg), color(bg))).toBeGreaterThanOrEqual(3);
  });

  it("matches the ratios documented in docs/design-tokens.md", () => {
    const rows = [...doc.matchAll(/^\| ([a-z-]+)(?: \([^)]*\))? \| ([a-z-]+) \| ([\d.]+) \|/gm)];
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const [, fg = "", bg = "", documented = ""] of rows) {
      expect(ratio(fg, bg).toFixed(2), `${fg} on ${bg}`).toBe(documented);
    }
  });
});
