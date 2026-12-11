import { describe, expect, it } from "vitest";
import html from "../../../index.html?raw";

/** The document shell every screen inherits (docs/accessibility.md). */
describe("index.html", () => {
  it("declares Japanese as the page language", () => {
    expect(html).toMatch(/<html lang="ja">/);
  });

  it("uses the safe areas, resizes for the soft keyboard and still allows zoom", () => {
    const viewport = /<meta name="viewport" content="([^"]+)"/.exec(html)?.[1] ?? "";
    expect(viewport).toContain("width=device-width");
    expect(viewport).toContain("viewport-fit=cover");
    expect(viewport).toContain("interactive-widget=resizes-content");
    // Pinch zoom must stay available (WCAG 1.4.4 Resize Text).
    expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale/);
  });
});
