# Design tokens and UI foundations

Acid Green ([design-guidelines.md](design-guidelines.md); replaces Soft Pop, plan §8; overview: [brand-preview.png](brand-preview.png)). This page records the token set, how it reaches components,
the font decision and the contrast checks for the color pairs actually used.

## Single source of truth

- **`public/assets/theme.css`** defines every token as a CSS custom property on `:root`.
  It is linked from the page head (generated from `src/config/theme.ts`), so a token can be changed
  without touching components. Another theme is another stylesheet with the same tokens; the build
  checks it, including the contrast pairs below (`checkTheme`, I-25, [customization.md](customization.md)).
- **`src/client/styles/index.css`** maps those properties to Tailwind CSS utilities with
  `@theme inline reference`: `bg-primary` compiles to `background-color: var(--color-primary)`,
  and Tailwind emits no copies of the values. Tailwind's default palette, fonts, radii, shadows
  and easings are removed (`--color-*: initial` …), so only brand tokens are available as utilities.
- Components in `src/client/components/` contain no hex values; they use the utilities above.

## Tokens

| Group | Tokens | Utilities |
|---|---|---|
| Color (approved) | `--color-brand` `#DDFC55` (Acid Green), `--color-primary` `#20251D` (Charcoal), `--color-background` `#FAFAF2` (Off-white), `--color-accent` `#EAEAE5` (the guideline's "Surface" grey), `--color-surface` `#FAFAF2`, `--color-text` `#20251D`, `--color-muted` `#595950`, `--color-danger` `#A51E35` | `bg-*`, `text-*`, `border-*` |
| Color (roles) | `--color-on-brand` (charcoal), `--color-on-primary` (off-white), `--color-border` `#77776F`, `--color-focus` (= primary), `--color-scrim` (text at 45%) | same |
| Spacing | `--space-1` = 0.25rem (4px), the single step; Tailwind's `--spacing` is mapped to it | Multiples only at the plan's scale: `p-1/2/3/4/6/8/12` = 4/8/12/16/24/32/48px |
| Radius | `--radius-card` 16px, `--radius-control` 12px, `--radius-pill` 999px, `--radius-bubble` 20px, `--radius-bubble-tail` 6px | `rounded-card` … |
| Elevation | `--shadow-soft` (none: flat by default), `--shadow-raised` (faint neutral lift for menus and dialogs) | `shadow-soft`, `shadow-raised` |
| Type | `--font-body`, `--font-display`, `--font-size-body` 1rem (16px), `-lead` 1.125rem, `-title` 1.5rem, `-display` 2rem (rem, so the browser font-size setting is respected; the root stays at 100%), `--line-height-body` 1.5 | `font-body`, `font-display`, `text-body` … |
| Motion | `--motion-fast` 120ms (press), `--motion-normal` 220ms (transition), `--motion-match` 320ms (match), `--ease-standard`, `--ease-pop` | `duration-fast/normal/match`, `ease-standard/pop` |
| Layout | `--tap-target` 44px, `--content-max` 560px | `tap-target`, `max-w-content` |

### Reduced Motion

Under `prefers-reduced-motion: reduce` every duration token becomes `0ms`, and transform
effects (e.g. the button press scale) are only applied with Tailwind's `motion-safe:` variant,
so the UI stays static. Tailwind's default transition duration/easing point at the motion tokens,
so a bare `transition` also becomes 0ms. No blinking animation is used.

The only looping animation is the gently bobbing speech bubble on the matchmaking screen
(`src/client/features/matching/matching.css`: an 8px rise and fall, no opacity or color change),
plus a one-off 320ms pop-in when a match is found. Under Reduced Motion both are removed: the
CSS drops them in a `prefers-reduced-motion` query and the components skip the classes
(`useReducedMotion`), so the screen is static, and the chat takes over without the 320ms delay.

Why the bob is acceptable under WCAG 2.2.2 (Pause, Stop, Hide): it is the screen's progress
indicator, not decoration beside other content. It runs only while the user waits for a match, stops
by itself when the wait ends (match, cancel, or the server's queue timeout, `LIMITS.queueTimeoutMs`
= 5 minutes), never flashes or changes color, and moves 8px. Users can stop it at any time with
"Cancel" (which ends the wait) or permanently with the OS Reduced Motion setting. If review decides
a separate pause control is still needed, it belongs on this screen, not in the tokens.

### Removed Tailwind defaults

Besides the palette, fonts, radii and shadows, the default type scale (`text-xs` … — sizes below
the 16px body minimum), leading/tracking scales and animations (`animate-pulse`, `animate-ping`,
`animate-bounce`) are removed. Use `text-body`, `text-lead`, `text-title` and `text-display`.

### Prohibited

Black outlines, italics (reset to normal in the base layer), hard shadows, neo-brutalism and
blinking are not part of the system. Focus is shown with a 3px primary outline, which is a
focus indicator rather than a decorative outline.

## Fonts

No font is requested from an external host.

| Role | Decision | License |
|---|---|---|
| Display (Latin headings, buttons) | **Nunito 800**, self-hosted from `@fontsource/nunito` (Latin subset only, 16.5 kB woff2, bundled by Vite) | SIL Open Font License 1.1 (verified in the package's `LICENSE`); redistribution and bundling allowed, the font must not be sold on its own |
| Body / Japanese | **System fonts**: `system-ui`, Hiragino, `Noto Sans JP` / Yu Gothic UI / Meiryo **only if installed locally** | n/a (nothing is shipped) |

Self-hosting Noto Sans JP (also OFL 1.1) was not adopted: the Japanese glyph set is several MB
per weight even as woff2, and subsetting would need a separate toolchain. Japanese text in
headings falls back to the system font's bold weight. Revisit if the system fonts prove inconsistent.

## Contrast (WCAG 2.2 AA)

Ratios computed with the WCAG relative-luminance formula. Normal text needs 4.5:1,
large/bold-large text and UI component boundaries 3:1.

| Foreground | Background | Ratio | Used for | Result |
|---|---|---|---|---|
| on-brand (charcoal) | brand | 13.49 | Primary CTA, own chat bubble | AA |
| on-primary (off-white) | primary | 14.90 | Charcoal fills (badges, selected states, the `inverse` button) | AA |
| on-primary (off-white) | danger | 7.06 | Danger button | AA |
| primary | background | 14.90 | Headings, ghost buttons, links, focus outline | AA |
| primary | surface | 14.90 | Dialog titles, chat header and menu | AA |
| primary | accent | 12.95 | Secondary buttons, hover fills | AA |
| text | background | 14.90 | Body text | AA |
| text | surface | 14.90 | Dialog, chat and input text | AA |
| text | accent | 12.95 | Partner chat bubble | AA |
| muted | surface | 6.74 | Hints, placeholders, message status | AA |
| muted | accent | 5.86 | Hints on grey fills | AA |
| danger | surface | 7.06 | Field error text, invalid input border | AA |
| border | surface | 4.30 | Input and composer borders (non-text ≥ 3:1) | AA (non-text) |
| focus | brand | 13.49 | Focus ring next to lime fills (non-text) | AA (non-text) |
| brand | background | 1.10 | — | **Never text or the only boundary: lime marks a fill, not an edge** |
| accent | background | 1.15 | — | **Grey fills are not boundaries: pair with position, text or a border** |

Device themes (THEME-01, approved in #170) replace only the neutrals and keep the brand pair (`on-brand` on `brand`
13.49). The build checks every pair in each (`checkTheme`); the lowest ratio per theme:

| Theme | Lowest text pair | Lowest non-text pair |
|---|---|---|
| Dark | muted on accent 6.36 | focus (olive `#7A8F27`) next to brand 3.13 |
| Sand | muted on accent 5.56 | border on surface 4.41 |
| Mist | muted on accent 5.50 | border on surface 4.29 |

Rule: `muted` and `danger` text appears only on `surface`. On `background` or `accent`, place it
inside a surface card or use `text` / `primary` instead. Disabled controls (50% opacity) are
exempt from contrast requirements but are also never the only state cue.

## Components

`src/client/components/`: `Button` (primary / inverse / secondary / ghost / danger, pill or rounded,
min 44px), `Card`, `Bubble` (own / partner; plain text only, author announced to screen readers),
`Input` / `TextArea` (visible label, linked hint and error, `aria-invalid`), `Dialog` (native
modal `<dialog>`: focus trap, Escape, labelled title/description), `Logo`.

Review them in the dev-only gallery: run `pnpm dev` and open `/?gallery`. Production builds do
not include the gallery.
