/**
 * Theme settings. Colors and the other design tokens are defined only as CSS custom properties
 * in the theme stylesheet (`public/assets/theme.css` by default, docs/design-guidelines.md); this file says which
 * stylesheet is used and what every theme must provide, and `checkTheme` verifies a stylesheet
 * against that contract. The build runs the check and refuses a theme that breaks it
 * (vite.config.ts), so a rebrand cannot silently lose a token or WCAG 2.2 AA contrast.
 * How to switch themes: docs/customization.md.
 *
 * Runtime-agnostic (no DOM or Node APIs): it only parses CSS text.
 */

export const THEME = {
  /** Stylesheet linked from the page head, served from `public/`. */
  stylesheet: "/assets/theme.css",
  /** Color token used for `<meta name="theme-color">` (the browser UI around the page). */
  themeColorToken: "background",
} as const;

/** Color tokens every theme defines as `#rrggbb` (the brand palette plus text on fills). */
export const PALETTE_TOKENS = [
  "brand",
  "primary",
  "background",
  "accent",
  "surface",
  "text",
  "muted",
  "danger",
  "on-brand",
  "on-primary",
] as const;

/** Derived color roles every theme defines; they may reference palette tokens with `var()`. */
export const ROLE_TOKENS = ["border", "focus", "scrim"] as const;

/** Non-color tokens the components rely on. */
export const LAYOUT_TOKENS = [
  "--space-1",
  "--radius-card",
  "--radius-control",
  "--radius-pill",
  "--radius-bubble",
  "--radius-bubble-tail",
  "--shadow-soft",
  "--shadow-raised",
  "--font-body",
  "--font-display",
  "--font-size-body",
  "--font-size-lead",
  "--font-size-title",
  "--font-size-display",
  "--line-height-body",
  "--motion-fast",
  "--motion-normal",
  "--motion-match",
  "--ease-standard",
  "--ease-pop",
  "--tap-target",
  "--content-max",
] as const;

export type ColorToken = (typeof PALETTE_TOKENS)[number] | (typeof ROLE_TOKENS)[number];

/** A foreground / background pair the screens actually use, and where. */
export type ContrastPair = readonly [fg: ColorToken, bg: ColorToken, where: string];

/** Text pairs used on the screens (WCAG 2.2 AA, normal-size text: 4.5:1). */
export const TEXT_CONTRAST_PAIRS: readonly ContrastPair[] = [
  ["on-brand", "brand", "primary CTA, own bubble"],
  ["on-primary", "primary", "charcoal fills (badges, selected states)"],
  ["on-primary", "danger", "danger button"],
  ["primary", "background", "headings, ghost buttons and links on the page background"],
  ["primary", "surface", "dialog titles, chat header and menu"],
  ["primary", "accent", "secondary buttons and hover fills"],
  ["text", "background", "body text on the page background"],
  ["text", "surface", "dialog, chat and input text"],
  ["text", "accent", "partner bubble"],
  ["muted", "surface", "hints, placeholders, message status, counter"],
  ["muted", "accent", "hints on grey fills"],
  ["danger", "surface", "field / send errors, failed safety status"],
];

/** Non-text pairs (component boundaries, focus ring, icons): 3:1. */
export const NON_TEXT_CONTRAST_PAIRS: readonly ContrastPair[] = [
  ["border", "surface", "input and composer borders"],
  ["focus", "background", "focus ring on the page background"],
  ["focus", "surface", "focus ring on dialogs and chat"],
  ["focus", "accent", "focus ring on grey fills"],
  ["focus", "brand", "focus ring next to lime fills"],
];

export const MIN_TEXT_CONTRAST = 4.5;
export const MIN_NON_TEXT_CONTRAST = 3;

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The first top-level `:root { … }` block: its body and where it sits in the comment-free CSS. */
function firstRootBlock(css: string): { body: string; start: number; end: number } | null {
  const match = /:root\s*\{([^}]*)\}/.exec(css);
  if (!match) return null;
  return { body: match[1] ?? "", start: match.index, end: match.index + match[0].length };
}

/** Declarations of the first `:root { … }` block, by custom property name. */
export function parseRootTokens(css: string): Map<string, string> {
  const body = firstRootBlock(stripComments(css))?.body ?? "";
  const tokens = new Map<string, string>();
  for (const match of body.matchAll(/(--[A-Za-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const [, name = "", value = ""] = match;
    tokens.set(name, value.trim().replace(/\s+/g, " "));
  }
  return tokens;
}

/**
 * Color tokens declared anywhere but the first `:root` block: a second `:root`, a media query
 * (`prefers-color-scheme: dark`, …) or another selector. The browser would apply them over the
 * checked values, so contrast could no longer be guaranteed; themes must define colors once.
 * (Other tokens may be redefined, e.g. the motion tokens under `prefers-reduced-motion`.)
 */
export function colorRedefinitions(css: string): string[] {
  const clean = stripComments(css);
  const root = firstRootBlock(clean);
  const found = new Set<string>();
  for (const match of clean.matchAll(/(--color-[A-Za-z0-9-]+)\s*:/g)) {
    const at = match.index;
    if (root && at >= root.start && at < root.end) continue;
    found.add(match[1] ?? "");
  }
  return [...found];
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * The `#rrggbb` value of a color token, following `var(--color-…)` references between color
 * tokens. Null when it is missing or not a plain hex color (e.g. `color-mix()`).
 */
export function resolveColor(tokens: Map<string, string>, name: ColorToken): string | null {
  let value = tokens.get(`--color-${name}`);
  for (let hops = 0; value !== undefined && hops < 5; hops++) {
    if (HEX.test(value)) return value.toUpperCase();
    const ref = /^var\(--color-([a-z-]+)\)$/.exec(value)?.[1];
    if (!ref) return null;
    value = tokens.get(`--color-${ref}`);
  }
  return null;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.2 contrast ratio of two `#rrggbb` colors. */
export function contrastRatio(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export interface ThemeReport {
  /** Everything that breaks the contract; empty when the theme may be used. */
  problems: string[];
  /** Resolved colors of the palette and roles (null where unresolvable). */
  colors: Record<ColorToken, string | null>;
}

/**
 * Checks a theme stylesheet: every palette token is `#rrggbb`, every role and layout token exists,
 * colors are defined only in the first `:root` block (so the checked values are the ones applied),
 * and every contrast pair in use meets WCAG 2.2 AA.
 */
export function checkTheme(css: string): ThemeReport {
  const tokens = parseRootTokens(css);
  const problems: string[] = [];
  const colors = {} as Record<ColorToken, string | null>;

  for (const name of PALETTE_TOKENS) {
    const value = tokens.get(`--color-${name}`);
    colors[name] = value !== undefined && HEX.test(value) ? value.toUpperCase() : null;
    if (value === undefined) problems.push(`--color-${name} is missing`);
    else if (!HEX.test(value)) problems.push(`--color-${name} must be a #rrggbb color`);
  }
  for (const name of ROLE_TOKENS) {
    colors[name] = resolveColor(tokens, name);
    if (!tokens.has(`--color-${name}`)) problems.push(`--color-${name} is missing`);
  }
  for (const name of LAYOUT_TOKENS) {
    if (!tokens.has(name)) problems.push(`${name} is missing`);
  }
  for (const name of colorRedefinitions(css)) {
    problems.push(
      `${name} is redefined outside the first :root block (define colors once; contrast is checked there)`,
    );
  }

  const check = (pairs: readonly ContrastPair[], min: number) => {
    for (const [fg, bg, where] of pairs) {
      const a = colors[fg];
      const b = colors[bg];
      if (a === null || b === null) {
        problems.push(`${fg} on ${bg}: needs #rrggbb colors to check contrast (${where})`);
        continue;
      }
      const ratio = contrastRatio(a, b);
      if (ratio < min) {
        problems.push(`${fg} on ${bg}: contrast ${ratio.toFixed(2)} < ${min} (${where})`);
      }
    }
  };
  check(TEXT_CONTRAST_PAIRS, MIN_TEXT_CONTRAST);
  check(NON_TEXT_CONTRAST_PAIRS, MIN_NON_TEXT_CONTRAST);

  return { problems, colors };
}
