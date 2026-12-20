---
name: customize
description: Rebrand or reconfigure chatpop — service name, taglines, description, repository link, logo and icons, color theme, screen copy, and numeric limits — through the validated settings in src/config, public/assets and the copy modules, then verify with the dev server, tests and build. Use when someone wants to fork chatpop as their own service, change its look or wording, or tune limits. Local changes only; never deploys.
---

# Customize chatpop

Every brand and limit setting lives in a few validated places; components never hard-code them. An
invalid value stops `pnpm dev`, `pnpm build` (and, for limits, the Worker) with a message naming the field.
The reference is `docs/customization.md`; read it before larger changes.

## Before you start

- Ask the operator what to change (name, copy, logo, colors, limits) and whether this is **chatpop itself**
  or **a fork**. For chatpop itself, the logo and the approved palette must not be replaced without review
  (plan §8); prepare the change on a branch and say it needs that review. Forks may change them freely.
- Work on a branch. Do not deploy, publish, or change anything on Cloudflare as part of a customization;
  that needs the operator's explicit approval and is outside this skill.
- Never put secrets, account or environment identifiers in any of these files: they are public and shipped
  to every browser.
- If the app does not run locally yet, use the `setup` skill first.

## Where things live

| What | File | Validated by |
|---|---|---|
| Name, taglines (en / ja / ko / zh-Hans / zh-Hant), description, repository link, logo, icons | `src/config/branding.ts` (`BRANDING`) | `BrandingSchema` |
| Colors and all other design tokens | `public/assets/theme.css` (or another stylesheet) | `checkTheme` in `src/config/theme.ts`, at build and dev start |
| Which stylesheet, browser theme color token | `src/config/theme.ts` (`THEME`) | the build |
| Screen copy | `src/client/features/*/copy.ts`, `src/client/features/errors/errorView.ts`, `src/client/features/ended/endedView.ts` | type check and tests |
| Numeric limits | `src/config/limits.ts` (`LIMITS`) | `LimitsSchema` |
| Opening hours | `src/config/opening-hours.ts` (`OPENING_HOURS`) | `OpeningHoursSchema` |

## Name, taglines, description, repository link

Edit `BRANDING` in `src/config/branding.ts`. Rules: `name` ≤ 32 characters, `tagline` / `taglineJa` / `taglineKo` / `taglineZhHans` / `taglineZhHant` / `taglineEs` / `taglineFr` / `taglineTh` ≤ 80,
`description` ≤ 160; plain text only (no `<`, `>` or control characters); `repositoryUrl` must be `https:`;
`BRANDING.siteUrl` is `null` or the service's `https:` origin (no path, query or credentials), used for the
share action and absolute link-preview URLs.
The page title, meta description, logo alt text, `"<screen> | <name>"` titles and copy that names the
service all follow from it; `index.html` names no brand (the `chatpop:brand-head` Vite plugin fills the head).

## Logo and icons

1. Put the files in `public/assets/` (`.svg`, `.png`, `.ico` or `.webp`). Paths in `BRANDING` must be
   `/assets/<file>`; nothing may load from another origin (the CSP allows self-hosted images only).
2. Set `BRANDING.logo` (`src`, `width`, `height`), `BRANDING.icons` (`svg`, `ico`, and the PNG icons `png`
   512×512, `png192` 192×192, `maskable` 512×512 with the mark inside the central safe zone, `appleTouch`
   180×180; the build checks each size), `BRANDING.shortName` (≤ 12, the name under the home screen icon) and
   `BRANDING.ogImage` (1200×630 link preview). For an SVG
   logo, `width` × `height` must equal its `viewBox` size; the build checks this and that every file exists.
3. **Check SVG files before using them.** An SVG is code. It must be a plain drawing:
   - no `<script>`, no `on*=` event attributes, no `<foreignObject>`;
   - no external references: no `http:`, `https:`, `//` or `data:` URLs in `href` / `xlink:href`, no
     `@import` or `url(...)` pointing elsewhere, no embedded fonts or images from other sites;
   - no tracking or metadata you do not want to publish (editor metadata, author names, file paths).

   A quick check (every command should print nothing):

   ```bash
   f=public/assets/<your-logo>.svg
   grep -niE '<script|<foreignObject|[[:space:]]on[a-z]+[[:space:]]*=' "$f"
   grep -niE '(href|src)[[:space:]]*=[[:space:]]*["'\'']?[[:space:]]*(https?:|//|data:|javascript:)' "$f"
   grep -niE '@import|url\([[:space:]]*["'\'']?[[:space:]]*(https?:|//|data:)' "$f"
   ```

   If anything is printed, remove it (or re-export the SVG as a plain path drawing) before continuing.
   The logo is shown with `<img>`, which does not run scripts, but the favicon and the file itself are
   still served as-is, so keep them clean.
4. For chatpop itself, do not overwrite `public/assets/logo.svg` without review.

## Colors (theme)

The theme stylesheet is the only place colors are defined. To change colors, either edit
`public/assets/theme.css` or use a separate stylesheet:

1. Copy `examples/themes/mint.css` (a complete theme that passes the checks) to
   `public/assets/themes/<name>.css` and change its values:

   ```bash
   mkdir -p public/assets/themes
   cp examples/themes/mint.css public/assets/themes/<name>.css
   ```

2. Set `THEME.stylesheet` in `src/config/theme.ts` to `"/assets/themes/<name>.css"`.
3. Run `pnpm dev` or `pnpm build`. The check refuses, with the reasons, a theme that:
   - misses a required token (palette as `#rrggbb`, role and layout tokens; see `docs/customization.md`);
   - defines a `--color-*` token anywhere but the first `:root` block (no dark-mode overrides in media queries);
   - fails WCAG 2.2 AA contrast for a pair the screens use (text 4.5:1, non-text 3:1).

   Fix the values it names; do not weaken the check.

Design rules (`docs/design-guidelines.md`, Acid Green): lime (`brand`) only as a fill with charcoal text, never
as text on light backgrounds; no gradients, glass, heavy shadows, italics or neo-brutalism; motion only
through the motion tokens. Components use only the CSS custom properties, so do
not add colors in components.

## Screen copy

Edit the strings in the copy modules listed above. Keep them plain text: they are rendered as text, never as
HTML. Use `BRANDING.name` (or `documentTitle(...)`) where the service is named instead of writing the name.
Tests assert some of this copy; update those assertions when the wording changes on purpose.

## Opening hours

`OPENING_HOURS` in `src/config/opening-hours.ts` is `null` (always open, the default) or one daily window:
`{ utcOffsetMinutes: 540, opens: "21:00", closes: "23:00" }` (times as `HH:MM` on a fixed UTC offset; `closes`
earlier than `opens` runs past midnight). Outside the window the server refuses new searches and the landing
page shows when the service opens; chats in progress go on. Details: `docs/customization.md`.

## Limits

Edit `LIMITS` in `src/config/limits.ts` only when asked, and keep the protections working:

- each value must stay in the range `LimitsSchema` allows, and unknown keys are rejected;
- combined rules must hold (for example a frame must fit the longest message, the frame rate must leave room
  for normal messaging and typing, the per-session report cap cannot exceed the total). The error names the rule;
- values marked provisional are finalized by load testing; changing a limit can change protocol behaviour for
  clients (`docs/protocol.md` §8), so mention it in the pull request.

Never raise a limit just to silence an error, and never set rate or safety limits to "practically unlimited"
(the schema refuses that too).

## Verify

```bash
pnpm dev          # open http://localhost:5173: logo, name, taglines, colors, title; also /?gallery
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

Check the landing, waiting, chat and ended screens at a narrow (about 375 px) and a wide width, and that
the browser tab shows the new title and icon.

## Done when

- The requested settings are changed only in the files above (plus new assets in `public/assets/`).
- New SVGs passed the safety check.
- `pnpm dev` shows the new brand, and lint, format check, type check, tests and build pass.
- For chatpop itself, a logo or palette change is on a branch and flagged for review; nothing was deployed.
