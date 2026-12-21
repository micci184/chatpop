import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserShareEnvironment,
  ShareDialog,
} from "../../../src/client/features/passport/ShareDialog";
import { serviceShareUrl } from "../../../src/client/features/share/payload";
import { LocaleProvider } from "../../../src/client/i18n/locale";

// CLEAN-10 (#193): the Passport share uses the same service URL as the top page's share, in the text and on the
// image: BRANDING.siteUrl when set, the page origin only as a fallback.

const drawn = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock("../../../src/client/features/passport/shareImage", () => ({
  drawShareImage: vi.fn(async (_canvas: unknown, content: { url: string }) => {
    drawn.urls.push(content.url);
  }),
  canvasToPng: vi.fn(async () => null),
}));

afterEach(() => {
  cleanup();
  drawn.urls = [];
});

describe("Passport share URL", () => {
  it("uses siteUrl when set, whatever host the page was opened on", () => {
    const env = browserShareEnvironment(
      "https://chatpop.example",
      "https://chatpop.someone.workers.dev",
    );
    expect(env.url).toBe("https://chatpop.example/");
    expect(env.url).toBe(serviceShareUrl("https://chatpop.example", "https://other.example"));
  });

  it("falls back to the page origin without siteUrl, always the root path", () => {
    expect(browserShareEnvironment(null, "http://127.0.0.1:5173").url).toBe(
      "http://127.0.0.1:5173/",
    );
  });

  it.each([
    ["https://chatpop.example", "chatpop.example"],
    [null, "localhost:3000"],
  ] as const)("draws the service host on the image (siteUrl %s)", async (siteUrl, host) => {
    const env = browserShareEnvironment(siteUrl, "http://localhost:3000");
    render(
      <LocaleProvider initial="ja">
        <ShareDialog
          open
          onClose={() => {}}
          title="My Passport"
          countries={["JP"]}
          environment={env}
        />
      </LocaleProvider>,
    );
    await vi.waitFor(() => expect(drawn.urls).toEqual([host]));
  });
});
