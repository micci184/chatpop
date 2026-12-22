// CLEAN-11 (#194): every key chatpop keeps in Web Storage is registered in BROWSER_STORAGE and described in the
// privacy draft, in the storage area it really uses. A new key without both fails here.
import { describe, expect, it } from "vitest";
import themeInit from "../../../public/assets/theme-init.js?raw";
import { PRIVACY } from "../../../src/client/features/legal/content";
import { plainText } from "../../../src/client/features/legal/document";
import { BROWSER_STORAGE } from "../../../src/client/lib/browserStorage";

const entries = Object.values(BROWSER_STORAGE);
const registered = new Set<string>(entries.map((entry) => entry.key));

/** The client sources and the public scripts, as text. */
const sources: Record<string, string> = {
  ...import.meta.glob<string>("../../../src/client/**/*.{ts,tsx}", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
  ...import.meta.glob<string>("../../../public/assets/*.js", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
};

/** The privacy draft's list items, one line each ("・<label>: …"). */
const items = plainText(PRIVACY)
  .split("\n")
  .filter((line) => line.startsWith("・"));

describe("browser storage keys", () => {
  it("reads the client sources", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.keys(sources).some((path) => path.endsWith("theme-init.js"))).toBe(true);
  });

  it("every quoted chatpop.<name> key in the client is registered in BROWSER_STORAGE", () => {
    for (const [file, text] of Object.entries(sources)) {
      for (const match of text.matchAll(/["'`](chatpop\.[A-Za-z]+)["'`]/g)) {
        expect(
          registered.has(match[1] as string),
          `${match[1]} in ${file} is not in BROWSER_STORAGE`,
        ).toBe(true);
      }
    }
  });

  it("are unique", () => {
    expect(registered.size).toBe(entries.length);
  });

  it.each(entries)("$key is described in the privacy draft, with its storage area", (entry) => {
    const item = items.find((line) => line.startsWith(`・${entry.policyItem}: `));
    expect(item, `no privacy item "${entry.policyItem}: …"`).toBeDefined();
    expect(item).toContain(`（${entry.area}）`);
  });

  it("the pre-paint theme script reads the registered theme key", () => {
    expect(themeInit).toContain(`"${BROWSER_STORAGE.theme.key}"`);
  });
});
