import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BRANDING } from "../../src/config/branding";
import { checkBrandAssets, renderBrandHead } from "../../src/config/document-head";
import { THEME } from "../../src/config/theme";

// PWA-01: the shipped brand files as the build reads them (latin1), so the icon sizes are real.
const publicDir = fileURLToPath(new URL("../../public", import.meta.url));
const readAsset = (path: string) => {
  const file = `${publicDir}${path}`;
  return existsSync(file) ? readFileSync(file, "latin1") : null;
};

describe("shipped brand icons", () => {
  it("exist and have the sizes the manifest and the head declare", () => {
    expect(checkBrandAssets(BRANDING, readAsset)).toEqual([]);
  });

  it("are linked from the head: the manifest and the 180 px Apple touch icon", () => {
    const head = renderBrandHead({
      branding: BRANDING,
      theme: THEME,
      themeCss: readFileSync(`${publicDir}${THEME.stylesheet}`, "utf8"),
      readAsset,
    });
    expect(head).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(head).toContain(`<link rel="apple-touch-icon" href="${BRANDING.icons.appleTouch}" />`);
  });
});
