# Branding, theme and limits (I-25)

A fork can become another service by changing settings only: the name, copy, logo, icons, palette and
limits. Components never hard-code any of them. Every setting is validated, and an invalid one stops the
dev server and the build (and, for limits, the Worker) with a message naming the bad field.

The `customize` Agent Skill (`.claude/skills/customize/SKILL.md`) walks an agent through these steps,
including a safety check for SVG logos and icons.

The default is chatpop with its approved palette and logo. Changing them for chatpop itself needs review
(plan §8); forks may change them freely.

| What | Where | Checked by |
|---|---|---|
| Name, taglines, description, repository link, logo, icons | `src/config/branding.ts` (`BRANDING`) | `BrandingSchema` (Zod) when the module loads |
| Colors and all other design tokens | the theme stylesheet, `public/assets/theme.css` by default | `checkTheme` (`src/config/theme.ts`) in the build |
| Which stylesheet, theme color for the browser UI | `src/config/theme.ts` (`THEME`) | the build |
| Numeric limits | `src/config/limits.ts` (`LIMITS`) | `LimitsSchema` (Zod) when the module loads |
| Opening hours (a daily window, or always open) | `src/config/opening-hours.ts` (`OPENING_HOURS`) | `OpeningHoursSchema` (Zod) when the module loads |
| Product copy (screen texts) | `src/client/features/*/copy.ts`, `errors/errorView.ts`, `ended/endedView.ts` | `Localized<T>` (type) and `tests/unit/client/locale.test.tsx` (they use `BRANDING.name` where the service is named) |
| POP Passport on / off, backup limits; the share line | `src/config/passport.ts` (`PASSPORT`); `PASSPORT_COPY.tagline` in `src/client/features/passport/copy.ts` (the share image also draws `BRANDING.logo` and the page's own address) | `PassportConfigSchema` (Zod) when the module loads; `Localized<T>` for the copy |
| Display languages, default language | `src/client/i18n/locale.ts` (`LOCALES`, `DEFAULT_LOCALE`) | the type checker and `tests/unit/client/locale.test.tsx` |

### Display languages

The interface ships in the languages listed in `LOCALES` (`ja`, `en`, `ko`, `zh-Hans`, `zh-Hant`, `es`, `fr`, `th`); `KNOWN_LOCALES`
lists every language the app is prepared for, which is also what the server accepts as a matching hint. The top
screen switches them with a short list that opens below the current language (the names are written in their own language). Translation and review
status: [i18n.md](i18n.md). The first visit starts in the stored manual choice, else the first of the browser's preferred
languages that ships (`zh-TW` / `zh-HK` / `zh-MO` / `zh-Hant*` → Traditional Chinese, other `zh*` → Simplified,
`ko*`, `en*`, `ja*`), else `DEFAULT_LOCALE` (`ja`). Only a manual switch is stored, under the one `chatpop.locale`
key.

To turn on a known language, add it to `LOCALES`. Every copy is typed `Localized<T>`, so each one without the new
language becomes a type error until it is translated; `tests/unit/client/locale.test.tsx` then fails on any copy
that is not exported, misses a key or has an empty string. Count and time texts use `src/client/i18n/format.ts`
(`formatCount`, `pluralCategory`, `formatClock`). No external fonts: the `lang` attribute lets the system fonts pick
the right glyphs. The legal texts stay Japanese; other languages show a note that the Japanese text applies.

## Branding

`BRANDING` feeds:

- the page head, generated at build time by the `chatpop:brand-head` Vite plugin (`vite.config.ts`,
  `src/config/document-head.ts`), which replaces the `<!-- chatpop:brand-head -->` marker in `index.html`
  with the title, description, theme color, icons, theme stylesheet and Open Graph tags (values HTML-escaped). `index.html`
  itself names no brand;
- the logo (`Logo`: `src`, alt text = name, aspect ratio from `logo.width` / `logo.height`, the image's
  intrinsic size such as the SVG viewBox);
- document titles through `documentTitle(screen)` → `"<screen> | <name>"` (the landing page uses the bare name);
- copy that names the service, the landing page taglines and the source code link.

Rules (`BrandingSchema`): name ≤ 32, taglines (`tagline`, `taglineJa`, `taglineKo`, `taglineZhHans`, `taglineZhHant`, `taglineEs`, `taglineFr`, `taglineTh`, one per display language) ≤ 80, description ≤ 160 characters, all plain text without
`<`, `>` or control characters; `repositoryUrl` must be `https:`; logo, icons and `ogImage` (the 1200×630 link preview) must be files under
`public/assets` (`/assets/<file>.svg|png|ico|webp`, no `..`), so nothing loads from another origin (the CSP
allows only self-hosted images anyway, docs/security-headers.md).

To rebrand: put the new logo and icons in `public/assets/`, then edit `BRANDING`. Keep the logo a plain
image file; text is always rendered as plain text.

## Theme

The stylesheet is the **only** place colors are defined (docs/design-guidelines.md). Components use Tailwind utilities
mapped to the custom properties (`src/client/styles/index.css`), so a different stylesheet restyles everything.

A theme must define (on `:root`):

- palette tokens as `#rrggbb`: `--color-brand`, `-primary`, `-background`, `-accent`, `-surface`, `-text`,
  `-muted`, `-danger`, `-on-brand`, `-on-primary` (`brand` fills the primary CTA and your own bubble, with
  `on-brand` text on it);
- role tokens `--color-border`, `--color-focus`, `--color-scrim` (may reference the palette with `var()`);
- the spacing, radius, shadow, type, motion and layout tokens listed in `LAYOUT_TOKENS`;
- colors (`--color-*`) defined only in the first `:root` block: a redefinition in a later `:root`, a media
  query such as `prefers-color-scheme: dark` or another selector is refused, because the browser would apply
  it over the checked values (other tokens may be redefined, e.g. motion under `prefers-reduced-motion`);
- WCAG 2.2 AA for every pair the screens use (`TEXT_CONTRAST_PAIRS` at 4.5:1, `NON_TEXT_CONTRAST_PAIRS` at
  3:1, with where each pair appears). This is the "warning" the plan asked for: a theme that fails is
  refused by the build with the failing pairs and ratios, rather than shipped.

`examples/themes/mint.css` is a complete alternative theme that passes the check. To use it (or your own):

1. copy it to `public/assets/themes/mint.css`;
2. set `THEME.stylesheet` to `"/assets/themes/mint.css"` in `src/config/theme.ts`;
3. run `pnpm dev` or `pnpm build`; problems are listed if the theme breaks the contract.

The build also checks that `BRANDING.logo.src` and every `BRANDING.icons.*` file exists under `public/`, and
that an SVG logo's viewBox size equals `logo.width` × `logo.height`.

`THEME.themeColorToken` picks the token used for `<meta name="theme-color">` (default `background`).

Keep the design rules when designing a theme (docs/design-guidelines.md, Acid Green for chatpop itself): one accent
color used as a fill with dark text (never light text on it, never accent-colored text on a light background); no
gradients, glass, heavy or hard offset shadows, italics or neo-brutalism; motion only through the motion tokens
(Reduced Motion sets them to 0ms). The display font (Nunito, self-hosted via `@fontsource`) is imported in `src/client/styles/index.css`;
changing it means adding a pinned font package (docs/dependencies.md).

## Limits

`LIMITS` is shared by the SPA and the Worker. `LimitsSchema` checks every value when the module loads:

- each value is a finite integer within a range (`Infinity`, `NaN`, fractions, negatives, zero rates and
  "practically unlimited" values are rejected; e.g. `maxConnections` 2–32,768, the Durable Object WebSocket
  limit; rate windows 1 s–1 h; `sessionTtlMs` 1 min–7 days);
- unknown keys (typos) are rejected;
- combinations must make sense: a frame fits the longest message (`frameMaxBytes ≥ 4 × messageMaxCodePoints
  + 256`), `typingIntervalToleranceMs < typingMinIntervalMs < typingTtlMs`, `pongTimeoutMs < pingIntervalMs`,
  `matchLocalePreferenceMs < queueTimeoutMs < sessionTtlMs` (`matchLocalePreferenceMs` 0–1 h: how long two waiters
  with different display languages are kept apart; 0 makes matching purely random), `queueMaxLength ≤ maxConnections`, `messageMaxLineBreaks <
  messageMaxCodePoints`, and `frameRate` leaves room for a normal client: in one `frameRate` window, the
  worst-case `messageRate` burst plus a typing update every `typingMinIntervalMs` plus 4 other frames, so
  legitimate users are never cut off with `policy_violation`. `requeueCooldownMs` is at least 1 s (0 would
  turn the protection off).
- the POP reaction limits: `reactionRate` (1–30 per window of 1 s–1 min) and `reactionMinIntervalMs`
  (100 ms–10 s) with `reactionIntervalToleranceMs` (smaller than the interval: the jitter the server forgives), where `reactionMinIntervalMs × reactionRate.count` must fit in the window (or the count would
  never apply); the `frameRate` check above also leaves room for a full reaction burst. Client only:
  `reactionMaxConcurrent` (1–10 animations at once) and `reactionAnimationMs` (600 ms–3 s);
- the safety limits (`reportRate`, `reportTtlMs`, `reportMaxPerSession`, `reportMaxStored`,
  `blockMaxPerSession`) must keep reporting and blocking working and bounded: every count is at least 1,
  reports are kept at least a day and at most a bounded period, storage caps have upper bounds, and the
  per-session report cap cannot exceed the total cap. Retention is a policy decision as well (privacy
  policy, I-31).

The exact bounds are in `src/config/limits.ts`; the rationale for the shipped values and how they were validated is in
docs/operations.md §3 (I-24). Changing a limit can change the protocol's behaviour for clients (docs/protocol.md §8).

## Opening hours

A small service spreads its visitors over the whole day, so two people are rarely there at the same moment. A
short daily window gathers them. `OPENING_HOURS` in `src/config/opening-hours.ts` is `null` (always open, the
default) or one daily window:

```ts
export const OPENING_HOURS: OpeningHours = defineOpeningHours({
  utcOffsetMinutes: 540, // the clock the times are written in: Japan, UTC+9
  opens: "21:00",
  closes: "23:00",
});
```

- `opens` / `closes` are `HH:MM`; `closes` earlier than `opens` runs past midnight. They must differ.
- `utcOffsetMinutes` is a fixed offset (-720 to 840). There are no daylight-saving rules: where the clocks
  change, adjust the offset twice a year.
- Outside the window the server refuses new searches (`closed`, docs/protocol.md §5) and the landing page shows
  the opening time, the remaining time and the daily window instead of the profile form and the start button, in
  the visitor's own time zone. Chats in progress and people already waiting are not ended at closing time.
- The same window applies every day. Turning it on or off is a code change and a deploy.

## Forking

Besides the settings above, a fork that publishes its own repository updates the places that name this one:

- `BRANDING.repositoryUrl` (`src/config/branding.ts`): the source link shown in the app.
- `.github/ISSUE_TEMPLATE/config.yml` and the direct link in `SECURITY.md`: the private vulnerability reporting form
  and `SECURITY.md`. GitHub requires absolute URLs there, so replace `micci184/chatpop` with the fork's owner and
  name.
- `SECURITY.md` and `CODE_OF_CONDUCT.md`: enable GitHub Private Vulnerability Reporting on the fork (it is the only
  reporting channel `SECURITY.md` names) and publish the fork's own private contact for conduct reports.
- `LICENSE`: keep the MIT notice of chatpop contributors; a fork may add its own copyright line for its changes.

`tests/unit/oss-docs.test.ts` checks that these links and `BRANDING.repositoryUrl` name the same repository.
