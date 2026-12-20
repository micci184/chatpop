import { describe, expect, it } from "vitest";
import mintTheme from "../../../examples/themes/mint.css?raw";
import indexHtml from "../../../index.html?raw";
import logoSvg from "../../../public/assets/logo.svg?raw";
import defaultTheme from "../../../public/assets/theme.css?raw";
import {
  BRANDING,
  type BrandingInput,
  BrandingSchema,
  defineBranding,
  documentTitle,
} from "../../../src/config/branding";
import {
  BRAND_HEAD_MARKER,
  checkBrandAssets,
  injectBrandHead,
  renderBrandHead,
  renderWebManifest,
} from "../../../src/config/document-head";
import { defineLimits, LIMITS, type LimitsInput, LimitsSchema } from "../../../src/config/limits";
import { checkTheme, colorRedefinitions, THEME } from "../../../src/config/theme";

describe("link previews and siteUrl (SHARE-01)", () => {
  const head = (siteUrl: string | null) =>
    renderBrandHead({
      branding: { ...BRANDING, siteUrl },
      theme: THEME,
      themeCss: defaultTheme,
    });
  const metas = (html: string) =>
    Object.fromEntries(
      [
        ...html.matchAll(
          /<meta (?:property|name)="((?:og|twitter):[\w:]+)" content="([^"]*)" \/>/g,
        ),
      ].map((m) => [m[1], m[2]]),
    );

  it("without siteUrl: one source for title and description, root-relative image, no og:url", () => {
    const tags = metas(head(null));
    expect(tags).toEqual({
      "og:type": "website",
      "og:site_name": BRANDING.name,
      "og:title": BRANDING.name,
      "og:description": BRANDING.description,
      "og:image": BRANDING.ogImage,
      "twitter:card": "summary_large_image",
      "twitter:title": BRANDING.name,
      "twitter:description": BRANDING.description,
    });
    expect(head(null)).toContain(`<title>${BRANDING.name}</title>`);
    expect(head(null)).toContain(`<meta name="description" content="${BRANDING.description}" />`);
  });

  it("with siteUrl: og:url and absolute, valid image URLs", () => {
    const tags = metas(head("https://chat.example"));
    expect(tags["og:url"]).toBe("https://chat.example/");
    expect(tags["og:image"]).toBe("https://chat.example/assets/ogp.png");
    expect(tags["twitter:image"]).toBe(tags["og:image"]);
    expect(new URL(tags["og:image"] ?? "").protocol).toBe("https:");
    expect(tags["og:title"]).toBe(tags["twitter:title"]);
  });

  it.each([
    ["https://chat.example", true],
    ["https://chat.example/", true],
    ["http://chat.example", false],
    ["https://user:pass@chat.example", false],
    ["https://chat.example/path", false],
    ["https://chat.example/?ref=x", false],
    ["https://chat.example/?", false],
    ["https://chat.example/#top", false],
    ["javascript:alert(1)", false],
    ["", false],
  ])("validates siteUrl %j", (siteUrl, valid) => {
    expect(BrandingSchema.safeParse({ ...BRANDING, siteUrl }).success).toBe(valid);
  });

  it("ships without a siteUrl until the production origin is fixed (#32)", () => {
    expect(BRANDING.siteUrl).toBeNull();
  });
});

describe("web app manifest (PWA-01)", () => {
  const manifest = JSON.parse(
    renderWebManifest(BRANDING, { theme: "#FAFAF2", background: "#FAFAF1" }),
  ) as Record<string, unknown> & { icons: { src: string; sizes: string; purpose: string }[] };

  it("is built from the brand and the theme colors, root-relative and standalone", () => {
    expect(manifest).toMatchObject({
      id: "/",
      name: BRANDING.name,
      short_name: BRANDING.shortName,
      description: BRANDING.description,
      start_url: "/",
      scope: "/",
      display: "standalone",
      theme_color: "#FAFAF2",
      background_color: "#FAFAF1",
    });
    expect(manifest.icons).toEqual([
      { src: BRANDING.icons.png192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: BRANDING.icons.png, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: BRANDING.icons.maskable, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
    // Nothing but the brand: no absolute URL, session, Passport or environment identifier.
    expect(JSON.stringify(manifest)).not.toMatch(/https?:|session|passport|token/i);
  });

  it("follows a rebrand", () => {
    const other = { ...BRANDING, name: "hushline", shortName: "hush" };
    expect(
      JSON.parse(renderWebManifest(other, { theme: "#000000", background: "#FFFFFF" })),
    ).toMatchObject({ name: "hushline", short_name: "hush", theme_color: "#000000" });
  });

  it("rejects an overlong short name", () => {
    expect(BrandingSchema.safeParse({ ...BRANDING, shortName: "x".repeat(13) }).success).toBe(
      false,
    );
  });
});

describe("limits", () => {
  it("the shipped limits pass the schema, including every key main defines", () => {
    const result = LimitsSchema.safeParse(LIMITS);
    expect(result.error?.issues ?? []).toEqual([]);
    // Each key of LIMITS has a schema entry (the schema is strict, so a new limit needs bounds).
    expect(Object.keys(LimitsSchema.shape).sort()).toEqual(Object.keys(LIMITS).sort());
  });

  const withChange = (change: Partial<Record<keyof LimitsInput, unknown>>) =>
    ({ ...LIMITS, ...change }) as unknown as LimitsInput;

  it.each([
    ["unlimited (Infinity)", { maxConnections: Number.POSITIVE_INFINITY }, "maxConnections"],
    ["not a number", { queueMaxLength: Number.NaN }, "queueMaxLength"],
    ["a fraction", { requeueCooldownMs: 1.5 }, "requeueCooldownMs"],
    ["negative", { requeueCooldownMs: -1 }, "requeueCooldownMs"],
    ["a requeue cooldown of 0 (protection off)", { requeueCooldownMs: 0 }, "requeueCooldownMs"],
    ["a zero rate", { messageRate: { count: 0, windowMs: 10_000 } }, "messageRate.count"],
    ["an extreme rate", { frameRate: { count: 1_000_000, windowMs: 1_000 } }, "frameRate.count"],
    ["a 1 ms window", { connectRate: { count: 10, windowMs: 1 } }, "connectRate.windowMs"],
    ["an extreme session TTL", { sessionTtlMs: 365 * 24 * 3_600_000 }, "sessionTtlMs"],
    ["over the DO socket limit", { maxConnections: 100_000 }, "maxConnections"],
    ["a token cap below real tokens", { turnstileTokenMaxLength: 100 }, "turnstileTokenMaxLength"],
    ["a string", { messageMaxCodePoints: "500" }, "messageMaxCodePoints"],
    ["no reports allowed", { reportRate: { count: 0, windowMs: 3_600_000 } }, "reportRate.count"],
    ["reports kept for minutes only", { reportTtlMs: 60_000 }, "reportTtlMs"],
    ["reports kept forever", { reportTtlMs: Number.POSITIVE_INFINITY }, "reportTtlMs"],
    ["no stored reports", { reportMaxStored: 0 }, "reportMaxStored"],
    ["no blocks kept", { blockMaxPerSession: 0 }, "blockMaxPerSession"],
    ["a missing value", { pingIntervalMs: undefined }, "pingIntervalMs"],
    [
      "no reactions allowed",
      { reactionRate: { count: 0, windowMs: 10_000 } },
      "reactionRate.count",
    ],
    ["a reaction interval of 0", { reactionMinIntervalMs: 0 }, "reactionMinIntervalMs"],
    ["no reaction on screen", { reactionMaxConcurrent: 0 }, "reactionMaxConcurrent"],
    ["a reaction flash", { reactionAnimationMs: 100 }, "reactionAnimationMs"],
    ["an endless reaction", { reactionAnimationMs: 60_000 }, "reactionAnimationMs"],
    [
      "a negative reaction tolerance",
      { reactionIntervalToleranceMs: -1 },
      "reactionIntervalToleranceMs",
    ],
  ])("rejects %s", (_name, change, path) => {
    const result = LimitsSchema.safeParse(withChange(change));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toContain(path);
  });

  it("rejects unknown keys (typos)", () => {
    expect(LimitsSchema.safeParse({ ...LIMITS, maxConnection: 5 }).success).toBe(false);
  });

  it.each([
    ["a frame too small for the longest message", { frameMaxBytes: 1_024 }, "frameMaxBytes"],
    [
      "a typing tolerance ≥ the interval",
      { typingIntervalToleranceMs: 2_000 },
      "typingIntervalToleranceMs",
    ],
    ["a typing TTL ≤ the interval", { typingTtlMs: 2_000 }, "typingTtlMs"],
    ["a pong timeout ≥ the ping interval", { pongTimeoutMs: 25_000 }, "pongTimeoutMs"],
    ["a queue longer than connections allow", { queueMaxLength: 101 }, "queueMaxLength"],
    [
      "a queue timeout ≥ the session",
      { queueTimeoutMs: 3_600_000, sessionTtlMs: 3_600_000 },
      "queueTimeoutMs",
    ],
    [
      "a per-session report cap above the total",
      { reportMaxPerSession: 50, reportMaxStored: 10 },
      "reportMaxPerSession",
    ],
    [
      "a frame rate below the message rate a client may use",
      { messageRate: { count: 100, windowMs: 10_000 }, frameRate: { count: 40, windowMs: 10_000 } },
      "frameRate",
    ],
    [
      "a reaction tolerance ≥ the interval",
      { reactionIntervalToleranceMs: 700 },
      "reactionIntervalToleranceMs",
    ],
    [
      "a reaction interval that makes the count unreachable",
      { reactionMinIntervalMs: 3_000 },
      "reactionMinIntervalMs",
    ],
    [
      "a short frame window that a message burst overruns",
      { frameRate: { count: 10, windowMs: 1_000 } },
      "frameRate",
    ],
  ])("rejects inconsistent limits: %s", (_name, change, path) => {
    const result = LimitsSchema.safeParse(withChange(change));
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual([path]);
  });

  it("accepts a frame rate with room for messages, typing and other events", () => {
    // 10 messages + 6 typing updates + 5 reactions + 4 others = 25 frames per 10 s window.
    expect(
      LimitsSchema.safeParse(withChange({ frameRate: { count: 25, windowMs: 10_000 } })).success,
    ).toBe(true);
    expect(
      LimitsSchema.safeParse(withChange({ frameRate: { count: 24, windowMs: 10_000 } })).success,
    ).toBe(false);
  });

  it("defineLimits throws a readable error and returns valid limits unchanged", () => {
    expect(() => defineLimits(withChange({ maxConnections: 0 }))).toThrow(
      /Invalid LIMITS .*maxConnections/,
    );
    const custom = withChange({ maxConnections: 500, queueMaxLength: 200 });
    expect(defineLimits(custom)).toBe(custom);
  });
});

describe("branding", () => {
  it("keeps chatpop and its approved logo as the default", () => {
    expect(BRANDING.name).toBe("chatpop");
    expect(BRANDING.tagline).toBe("No names. Just vibes.");
    expect(BRANDING.taglineJa).toBe("知らない誰かと、ちょっとだけ。");
    expect(BRANDING.logo).toEqual({
      src: "/assets/logo.svg",
      darkSrc: "/assets/logo-dark.svg",
      width: 1813,
      height: 488,
    });
    // The intrinsic size matches the approved SVG's viewBox.
    expect(logoSvg).toMatch(/viewBox="-12 -12 1813 488"/);
    expect(BRANDING.ogImage).toBe("/assets/ogp.png");
  });

  it("titles screens as '<screen> | <name>'", () => {
    expect(documentTitle()).toBe("chatpop");
    expect(documentTitle("チャット中")).toBe("チャット中 | chatpop");
  });

  const other: BrandingInput = {
    name: "hushline",
    tagline: "Say hi.",
    taglineJa: "ひとことから、はじめよう。",
    taglineKo: "한마디부터 시작해요.",
    taglineZhHans: "从一句话开始。",
    taglineZhHant: "從一句話開始。",
    taglineEs: "Di hola.",
    taglineFr: "Dites bonjour.",
    taglineTh: "ทักทายกันหน่อย",
    shortName: "hushline",
    siteUrl: null,
    description: "Say hi. ひとことから、はじめよう。",
    repositoryUrl: "https://example.com/hushline",
    logo: {
      src: "/assets/hushline/logo.svg",
      darkSrc: "/assets/hushline/logo-dark.svg",
      width: 300,
      height: 80,
    },
    icons: {
      svg: "/assets/hushline/icon.svg",
      ico: "/assets/favicon.ico",
      png: "/assets/icon.png",
      png192: "/assets/hushline/icon-192.png",
      maskable: "/assets/hushline/maskable.png",
      appleTouch: "/assets/hushline/apple-touch.png",
    },
    ogImage: "/assets/hushline/og.png",
  };

  it("accepts another brand", () => {
    expect(defineBranding(other)).toBe(other);
  });

  it.each([
    ["an empty name", { name: "  " }, "name"],
    ["markup in the name", { name: "<b>x</b>" }, "name"],
    ["a control character in copy", { tagline: "hi\u0007" }, "tagline"],
    ["an overlong description", { description: "x".repeat(161) }, "description"],
    ["a non-https repository", { repositoryUrl: "http://example.com/x" }, "repositoryUrl"],
    ["a javascript: URL", { repositoryUrl: "javascript:alert(1)" }, "repositoryUrl"],
    [
      "a logo outside /assets",
      { logo: { ...other.logo, src: "https://evil.example/logo.svg" } },
      "logo.src",
    ],
    [
      "a path escaping /assets",
      { icons: { ...other.icons, svg: "/assets/../secret.svg" } },
      "icons.svg",
    ],
    ["a zero-size logo", { logo: { ...other.logo, width: 0 } }, "logo.width"],
  ])("rejects %s", (_name, change, path) => {
    const result = BrandingSchema.safeParse({ ...other, ...change });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toContain(path);
    expect(() => defineBranding({ ...other, ...change } as BrandingInput)).toThrow(
      /Invalid BRANDING/,
    );
  });
});

describe("theme", () => {
  it("the default theme keeps the approved chatpop palette and passes the contract", () => {
    const report = checkTheme(defaultTheme);
    expect(report.problems).toEqual([]);
    expect(report.colors).toMatchObject({
      brand: "#DDFC55",
      primary: "#20251D",
      background: "#FAFAF2",
      accent: "#EAEAE5",
      surface: "#FAFAF2",
      text: "#20251D",
      muted: "#595950",
      danger: "#A51E35",
      "on-brand": "#20251D",
      "on-primary": "#FAFAF2",
      border: "#77776F",
      focus: "#20251D",
    });
    expect(THEME.stylesheet).toBe("/assets/theme.css");
  });

  it("the example mint theme passes the contract", () => {
    expect(checkTheme(mintTheme).problems).toEqual([]);
  });

  it("lets non-color tokens be redefined later (reduced motion), but not colors", () => {
    expect(defaultTheme).toMatch(/prefers-reduced-motion[\s\S]*:root/);
    expect(colorRedefinitions(defaultTheme)).toEqual([]);
  });

  it.each([
    [
      "a dark-mode media query",
      "@media (prefers-color-scheme: dark) { :root { --color-muted: #FFF0F8; } }",
    ],
    ["a second :root block", ":root { --color-text: #FFE0F0; }"],
    ["another selector", "body { --color-primary: #FFD0E8; }"],
  ])("refuses colors redefined in %s, which the browser would apply unchecked", (_name, extra) => {
    const { problems } = checkTheme(`${defaultTheme}\n${extra}\n`);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^--color-[a-z]+ is redefined outside the first :root block/);
  });

  it("reports missing tokens, non-hex palette colors and failing contrast", () => {
    const broken = defaultTheme
      .replace(/--color-accent:[^;]+;/, "")
      .replace(/--color-surface:[^;]+;/, "--color-surface: rebeccapurple;")
      .replace(/--color-muted:[^;]+;/, "--color-muted: #F0E0F0;")
      .replace(/--tap-target:[^;]+;/, "");
    const { problems } = checkTheme(broken);
    expect(problems).toContain("--color-accent is missing");
    expect(problems).toContain("--color-surface must be a #rrggbb color");
    expect(problems).toContain("--tap-target is missing");
    const lowContrast = checkTheme(
      defaultTheme.replace(/--color-muted:[^;]+;/, "--color-muted: #E0C8DC;"),
    );
    expect(lowContrast.problems).toEqual([
      expect.stringMatching(/^muted on surface: contrast [\d.]+ < 4\.5/),
      expect.stringMatching(/^muted on accent: contrast [\d.]+ < 4\.5/),
    ]);
  });
});

describe("page head", () => {
  it("index.html has no hard-coded brand, only the marker", () => {
    expect(indexHtml).toContain(BRAND_HEAD_MARKER);
    expect(indexHtml).not.toMatch(/<title>|theme-color|rel="icon"|name="description"/);
  });

  it("renders the default brand head", () => {
    const html = injectBrandHead(indexHtml, {
      branding: BRANDING,
      theme: THEME,
      themeCss: defaultTheme,
    });
    expect(html).not.toContain(BRAND_HEAD_MARKER);
    expect(html).toContain("<title>chatpop</title>");
    expect(html).toContain('<meta name="theme-color" content="#FAFAF2" />');
    expect(html).toContain('<meta property="og:image" content="/assets/ogp.png" />');
    expect(html).toContain('<link rel="stylesheet" href="/assets/theme.css" />');
    expect(html).toContain('<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />');
  });

  it("switches brand and theme from settings alone", () => {
    const head = renderBrandHead({
      branding: { ...BRANDING, name: "hushline", description: "Say hi & more" },
      theme: { stylesheet: "/assets/themes/mint.css", themeColorToken: "background" },
      themeCss: mintTheme,
    });
    expect(head).toContain("<title>hushline</title>");
    expect(head).toContain('content="Say hi &amp; more"');
    expect(head).toContain('<meta name="theme-color" content="#B9EEDB" />');
    expect(head).toContain('href="/assets/themes/mint.css"');
    expect(head).not.toContain("chatpop");
  });

  describe("brand assets", () => {
    /** The first bytes of a PNG of the given size, read as latin1 like the build does. */
    const png = (size: number) => {
      const int = (n: number) =>
        String.fromCharCode(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
      return `\x89PNG\r\n\x1a\n\0\0\0\rIHDR${int(size)}${int(size)}`;
    };
    const files: Record<string, string> = {
      "/assets/logo.svg": logoSvg,
      "/assets/logo-dark.svg": logoSvg,
      "/assets/favicon.svg": "<svg/>",
      "/assets/favicon.ico": "ico",
      "/assets/favicon.png": png(512),
      "/assets/icon-192.png": png(192),
      "/assets/icon-maskable-512.png": png(512),
      "/assets/apple-touch-icon.png": png(180),
      "/assets/ogp.png": "png",
    };
    const readAsset = (path: string) => files[path] ?? null;

    it("accepts the default logo and icons", () => {
      expect(checkBrandAssets(BRANDING, readAsset)).toEqual([]);
    });

    it("reports a missing logo or icon (e.g. a typo)", () => {
      const typo = {
        ...BRANDING,
        logo: { ...BRANDING.logo, src: "/assets/logo-typo-x7q.svg" },
        icons: { ...BRANDING.icons, png: "/assets/favicon-typo-x7q.png" },
      };
      expect(checkBrandAssets(typo, readAsset)).toEqual([
        "BRANDING.logo.src: /assets/logo-typo-x7q.svg does not exist under public/",
        "BRANDING.icons.png: /assets/favicon-typo-x7q.png does not exist under public/",
      ]);
    });

    it("reports an installed-app icon of the wrong size or format", () => {
      const read = (path: string) =>
        path === "/assets/apple-touch-icon.png"
          ? png(512)
          : path === "/assets/icon-192.png"
            ? "GIF89a"
            : readAsset(path);
      expect(checkBrandAssets(BRANDING, read)).toEqual([
        "BRANDING.icons.png192: /assets/icon-192.png must be a PNG",
        "BRANDING.icons.appleTouch: /assets/apple-touch-icon.png is 512×512, must be 180×180",
      ]);
    });

    it("reports an SVG logo whose viewBox does not match width / height", () => {
      const wrongSize = { ...BRANDING, logo: { ...BRANDING.logo, width: 400 } };
      expect(checkBrandAssets(wrongSize, readAsset)).toEqual([
        expect.stringMatching(
          /^BRANDING\.logo\.src: width\/height 400×488 do not match the SVG viewBox/,
        ),
        expect.stringMatching(
          /^BRANDING\.logo\.darkSrc: width\/height 400×488 do not match the SVG viewBox/,
        ),
      ]);
    });

    it("makes the head refuse to render when a brand file is missing", () => {
      const input = { branding: BRANDING, theme: THEME, themeCss: defaultTheme };
      expect(renderBrandHead({ ...input, readAsset })).toContain("<title>chatpop</title>");
      expect(() => renderBrandHead({ ...input, readAsset: () => null })).toThrow(
        /Brand assets are invalid[\s\S]*logo\.src/,
      );
    });
  });

  it("refuses a theme that breaks the contract or a stylesheet outside /assets", () => {
    const input = { branding: BRANDING, theme: THEME, themeCss: defaultTheme };
    expect(() =>
      renderBrandHead({ ...input, themeCss: defaultTheme.replace(/--color-primary:[^;]+;/, "") }),
    ).toThrow(/--color-primary is missing/);
    expect(() =>
      renderBrandHead({ ...input, theme: { ...THEME, stylesheet: "https://cdn.example/t.css" } }),
    ).toThrow(/THEME.stylesheet/);
    expect(() =>
      renderBrandHead({ ...input, theme: { ...THEME, themeColorToken: "nope" } }),
    ).toThrow(/themeColorToken/);
    expect(() => injectBrandHead("<head></head>", input)).toThrow(/must contain/);
  });
});
