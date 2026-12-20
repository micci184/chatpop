import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import themeCss from "../../../public/assets/theme.css?raw";
import initScript from "../../../public/assets/theme-init.js?raw";
import {
  DEFAULT_THEME,
  parseThemeChoice,
  resetThemeForTests,
  resolveTheme,
  setThemeChoice,
  THEME_CHOICES,
  THEME_IDS,
  THEME_STORAGE_KEY,
  type ThemeChoice,
} from "../../../src/client/features/theme/preference";
import { BRANDING } from "../../../src/config/branding";
import { renderBrandHead } from "../../../src/config/document-head";
import { checkTheme, THEME, type ThemeDefinition } from "../../../src/config/theme";

// THEME-01: device-stored color themes over the default Acid Green.

describe("theme contract", () => {
  it("ships Acid Green as the default and every theme passes the contract", () => {
    expect(THEME.themes[0]).toEqual({ id: "acid-green", scheme: "light" });
    expect(THEME_IDS).toEqual(["acid-green", "dark", "sand", "mist"]);
    const report = checkTheme(themeCss, THEME.themes);
    expect(report.problems).toEqual([]);
    expect(Object.keys(report.themeColors)).toEqual(["dark", "sand", "mist"]);
    // The brand stays: lime with charcoal on it, in every theme.
    for (const colors of Object.values(report.themeColors)) {
      expect(colors.brand).toBe("#DDFC55");
      expect(colors["on-brand"]).toBe("#20251D");
    }
    expect(report.colors.brand).toBe("#DDFC55");
  });

  const extra = (block: string, themes: readonly ThemeDefinition[] = THEME.themes) =>
    checkTheme(`${themeCss}\n${block}\n`, themes).problems;

  it("refuses a listed theme that is missing or defined twice", () => {
    const withoutMist = themeCss.replace(/\[data-theme="mist"\]\s*\{[^}]*\}/, "");
    expect(checkTheme(withoutMist, THEME.themes).problems).toContain(
      '[data-theme="mist"] must be defined exactly once (found 0)',
    );
    expect(extra('[data-theme="mist"] { color-scheme: light; }')).toContain(
      '[data-theme="mist"] must be defined exactly once (found 2)',
    );
  });

  it("refuses a theme block that is not listed, nested, or defines more than colors", () => {
    expect(extra('[data-theme="neon"] { color-scheme: light; }')).toContain(
      '[data-theme="neon"] is not one of THEME.themes (after the default)',
    );
    const themes = [...THEME.themes, { id: "night", scheme: "dark" }] as const;
    expect(
      extra(
        '@media (min-width: 1px) { [data-theme="night"] { color-scheme: dark; --color-text: #FFFFFF; } }',
        themes,
      ),
    ).toContain('[data-theme="night"] must be a top-level block, not inside a media query');
    expect(
      extra('[data-theme="night"] { color-scheme: dark; --radius-card: 0; }', [
        ...THEME.themes,
        { id: "night", scheme: "dark" },
      ]),
    ).toContain('[data-theme="night"] may define only colors and color-scheme, not --radius-card');
  });

  it("refuses a wrong color-scheme, a non-hex color and failing contrast in a theme", () => {
    const broken = themeCss
      .replace(/(\[data-theme="sand"\]\s*\{\s*color-scheme:\s*)light/, "$1dark")
      .replace(/(\[data-theme="sand"\][^}]*--color-muted:\s*)#5C5646/, "$1#C8C1B0")
      .replace(/(\[data-theme="mist"\][^}]*--color-text:\s*)#1D2228/, "$1rgb(0 0 0)");
    const problems = checkTheme(broken, THEME.themes).problems;
    expect(problems).toContain('[data-theme="sand"] must set color-scheme: light');
    expect(problems).toContainEqual(
      expect.stringMatching(/^\[data-theme="sand"\] muted on surface: contrast \d\.\d\d < 4\.5/),
    );
    expect(problems).toContain('[data-theme="mist"] --color-text must be a #rrggbb color');
  });

  it("still refuses colors redefined anywhere else", () => {
    expect(
      extra("@media (prefers-color-scheme: dark) { :root { --color-text: #FFFFFF; } }"),
    ).toContainEqual(expect.stringMatching(/--color-text is redefined outside/));
  });

  it("puts the pre-paint script in the head right after the stylesheet", () => {
    const head = renderBrandHead({ branding: BRANDING, theme: THEME, themeCss });
    expect(head).toMatch(
      /<link rel="stylesheet" href="\/assets\/theme\.css" \/>\s*<script src="\/assets\/theme-init\.js"><\/script>/,
    );
    expect(() =>
      renderBrandHead({
        branding: BRANDING,
        theme: { ...THEME, initScript: "https://cdn.example/x.js" },
        themeCss,
      }),
    ).toThrow(/THEME.initScript/);
  });
});

describe("stored theme choice", () => {
  it.each([
    [null, "acid-green"],
    ["", "acid-green"],
    ["not json", "acid-green"],
    ["null", "acid-green"],
    ['"dark"', "acid-green"],
    ['{"v":2,"theme":"dark"}', "acid-green"],
    ['{"v":1,"theme":"neon"}', "acid-green"],
    ['{"v":1,"theme":"__proto__"}', "acid-green"],
    ['{"v":1}', "acid-green"],
    ['{"v":1,"theme":"dark"}', "dark"],
    ['{"v":1,"theme":"sand"}', "sand"],
    ['{"v":1,"theme":"device"}', "device"],
  ] as const)("reads %j as %s (corrupt data falls back to the default)", (raw, want) => {
    expect(parseThemeChoice(raw)).toBe(want);
  });

  it("resolves 'device' to dark or the default, and anything else to itself", () => {
    expect(resolveTheme("device", true)).toBe("dark");
    expect(resolveTheme("device", false)).toBe(DEFAULT_THEME);
    for (const id of THEME_IDS) {
      expect(resolveTheme(id, true)).toBe(id);
      expect(resolveTheme(id, false)).toBe(id);
    }
  });
});

describe("theme-init.js agrees with the app", () => {
  let prefersDark = false;
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" && prefersDark,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    resetThemeForTests();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    resetThemeForTests();
  });

  it("lists the same themes, default and device-dark theme as THEME", () => {
    expect(initScript).toContain(`var THEMES = ${JSON.stringify(THEME_IDS).replace(/,/g, ", ")};`);
    expect(initScript).toContain(`var DEFAULT_THEME = "${DEFAULT_THEME}";`);
    expect(initScript).toContain(`var DEVICE_DARK = "${THEME.deviceDark}";`);
    expect(initScript).toContain(`"${THEME_STORAGE_KEY}"`);
  });

  const stored = [
    null,
    "garbage",
    '{"v":1,"theme":"neon"}',
    ...THEME_CHOICES.map((choice) => JSON.stringify({ v: 1, theme: choice })),
  ];
  for (const raw of stored) {
    for (const dark of [false, true]) {
      it(`sets the same data-theme for ${raw ?? "nothing stored"} (device dark: ${dark})`, () => {
        prefersDark = dark;
        if (raw !== null) localStorage.setItem(THEME_STORAGE_KEY, raw);
        new Function(initScript)();
        const want = resolveTheme(parseThemeChoice(raw), dark);
        expect(document.documentElement.getAttribute("data-theme")).toBe(
          want === DEFAULT_THEME ? null : want,
        );
      });
    }
  }

  it("keeps working when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    new Function(initScript)();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("stores a new choice and applies it at once", () => {
    setThemeChoice("mist");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('{"v":1,"theme":"mist"}');
    expect(document.documentElement.getAttribute("data-theme")).toBe("mist");
    setThemeChoice("acid-green" satisfies ThemeChoice);
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });
});
