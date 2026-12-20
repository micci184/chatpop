import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TAGLINES } from "../../../src/client/features/landing/taglines";
import { SHARE_COPY } from "../../../src/client/features/share/copy";
import {
  serviceSharePayload,
  serviceShareUrl,
  xIntentUrl,
} from "../../../src/client/features/share/payload";
import {
  type ServiceShareEnvironment,
  ShareService,
} from "../../../src/client/features/share/ShareService";
import { LOCALES, type Locale, LocaleProvider } from "../../../src/client/i18n/locale";
import { BRANDING } from "../../../src/config/branding";
import { expectNoAxeViolations } from "./axe";

const ORIGIN = "http://localhost:5173";

function env(overrides: Partial<ServiceShareEnvironment> = {}) {
  return {
    canShare: true,
    share: vi.fn(async (_data: ShareData) => {}),
    copyText: vi.fn(async (_text: string) => {}),
    origin: ORIGIN,
    ...overrides,
  };
}

const renderShare = (environment: ServiceShareEnvironment, locale: Locale = "ja") =>
  render(
    <LocaleProvider initial={locale}>
      <main>
        <h1>chatpop</h1>
        <ShareService environment={environment} />
      </main>
    </LocaleProvider>,
  );

const open = (locale: Locale = "ja") =>
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(SHARE_COPY[locale].entry(BRANDING.name)) }),
  );

beforeEach(() => {
  document.title = "chatpop";
});
afterEach(cleanup);

describe("share payload (SHARE-01)", () => {
  it("is only the brand's name and tagline and the root URL", () => {
    for (const locale of LOCALES) {
      const payload = serviceSharePayload(locale, ORIGIN, null);
      expect(Object.keys(payload).sort()).toEqual(["text", "title", "url"]);
      expect(payload).toEqual({
        title: BRANDING.name,
        text: `${BRANDING.name} – ${TAGLINES[locale]}`,
        url: `${ORIGIN}/`,
      });
    }
  });

  it("uses siteUrl when set and never keeps a path, query or fragment of the page", () => {
    expect(serviceShareUrl("https://chat.example", ORIGIN)).toBe("https://chat.example/");
    expect(serviceShareUrl(null, "https://chat.example")).toBe("https://chat.example/");
    // Even if the origin given carried more, only the root is shared.
    expect(serviceShareUrl(null, "https://chat.example/passport?x=1#y")).toBe(
      "https://chat.example/",
    );
  });

  it("encodes the X intent text and URL in every language", () => {
    for (const locale of LOCALES) {
      const payload = serviceSharePayload(locale, ORIGIN, "https://chat.example");
      const intent = new URL(xIntentUrl(payload));
      expect(`${intent.origin}${intent.pathname}`).toBe("https://x.com/intent/post");
      expect(intent.searchParams.get("text")).toBe(payload.text);
      expect(intent.searchParams.get("url")).toBe("https://chat.example/");
      expect([...intent.searchParams.keys()]).toEqual(["text", "url"]);
    }
  });
});

describe("share sheet on the top page", () => {
  it("shares through Web Share, with a plain X link and copy link", async () => {
    const e = env();
    renderShare(e);
    open();
    const ja = SHARE_COPY.ja;
    const x = screen.getByRole("link", { name: new RegExp(ja.postOnX) });
    expect(x.textContent).toBe(`${ja.postOnX}${ja.newTab}`);
    expect(x.getAttribute("target")).toBe("_blank");
    expect(x.getAttribute("rel")).toBe("noopener noreferrer");
    expect(x.getAttribute("href")).toBe(xIntentUrl(serviceSharePayload("ja", ORIGIN, null)));
    await expectNoAxeViolations();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: ja.share })));
    expect(e.share).toHaveBeenCalledWith(serviceSharePayload("ja", ORIGIN, null));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("treats a cancelled share sheet as no error, and reports other failures", async () => {
    const e = env({
      share: vi.fn(async () => {
        throw new DOMException("cancelled", "AbortError");
      }),
    });
    renderShare(e);
    open();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: SHARE_COPY.ja.share })),
    );
    expect(screen.getByRole("status").textContent).toBe("");
    vi.mocked(e.share).mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: SHARE_COPY.ja.share })),
    );
    expect(screen.getByRole("status").textContent).toBe(SHARE_COPY.ja.shareFailed);
  });

  it("shows X and copy link directly where Web Share is missing", () => {
    renderShare(env({ canShare: false }));
    open();
    expect(screen.queryByRole("button", { name: SHARE_COPY.ja.share })).toBeNull();
    expect(screen.getByRole("link", { name: new RegExp(SHARE_COPY.ja.postOnX) })).toBeTruthy();
    expect(screen.getByRole("button", { name: SHARE_COPY.ja.copyLink })).toBeTruthy();
  });

  it("copies only the service URL and announces the result", async () => {
    const e = env({ canShare: false });
    renderShare(e);
    open();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: SHARE_COPY.ja.copyLink })),
    );
    expect(e.copyText).toHaveBeenCalledWith(`${ORIGIN}/`);
    expect(screen.getByRole("status").textContent).toBe(SHARE_COPY.ja.linkCopied);
    vi.mocked(e.copyText).mockRejectedValueOnce(new Error("denied"));
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: SHARE_COPY.ja.copyLink })),
    );
    expect(screen.getByRole("status").textContent).toBe(SHARE_COPY.ja.copyFailed);
  });

  it("has its controls in every display language", () => {
    for (const locale of LOCALES) {
      const copy = SHARE_COPY[locale];
      for (const value of Object.values(copy)) {
        expect(typeof value === "function" ? value(BRANDING.name) : value).not.toBe("");
      }
      renderShare(env(), locale);
      open(locale);
      expect(screen.getByRole("dialog", { name: copy.title(BRANDING.name) })).toBeTruthy();
      cleanup();
    }
  });
});
