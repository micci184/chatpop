import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CreateSessionResult,
  createSession,
} from "../../../src/client/features/session/createSession";
import { VERIFICATION_COPY } from "../../../src/client/features/turnstile/copy";
import { HumanCheck } from "../../../src/client/features/turnstile/HumanCheck";
import {
  loadTurnstile,
  type TurnstileApi,
  type TurnstileRenderOptions,
} from "../../../src/client/features/turnstile/loadTurnstile";
import { resolveSiteKey } from "../../../src/client/features/turnstile/siteKey";
import { LandingPage } from "../../../src/client/pages/LandingPage";
import {
  TURNSTILE_ACTION,
  TURNSTILE_SCRIPT_URL,
  TURNSTILE_TEST_SITE_KEYS,
} from "../../../src/shared/turnstile";

const SITE_KEY = "0x4AAAAAAA-client-test-sitekey";

function installTurnstile() {
  const widgets: TurnstileRenderOptions[] = [];
  const api: TurnstileApi = {
    render: vi.fn((_el: HTMLElement, options: TurnstileRenderOptions) => {
      widgets.push(options);
      return `w${widgets.length}`;
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  window.turnstile = api;
  return { api, widgets };
}

let turnstile: ReturnType<typeof installTurnstile>;

beforeEach(() => {
  turnstile = installTurnstile();
});
afterEach(() => {
  cleanup();
  delete window.turnstile;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const script of document.querySelectorAll("script")) script.remove();
});

async function widgetCount(n: number) {
  await waitFor(() => expect(turnstile.widgets).toHaveLength(n));
}

function lastWidget(): TurnstileRenderOptions {
  const widget = turnstile.widgets.at(-1);
  if (!widget) throw new Error("no widget rendered");
  return widget;
}

function renderCheck(result: CreateSessionResult = { ok: true, sessionExpiresAt: 1 }) {
  const onVerified = vi.fn();
  const create = vi.fn(async (_token: string) => result);
  const view = render(
    <HumanCheck onVerified={onVerified} siteKey={SITE_KEY} createSession={create} />,
  );
  return { onVerified, create, ...view };
}

describe("HumanCheck", () => {
  it("renders the widget with the sitekey and the start action, announcing progress", async () => {
    renderCheck();
    await widgetCount(1);
    expect(lastWidget()).toMatchObject({
      sitekey: SITE_KEY,
      action: TURNSTILE_ACTION,
      language: "ja",
      appearance: "interaction-only",
      "response-field": false,
    });
    expect(screen.getByRole("status").textContent).toBe(VERIFICATION_COPY.checking);
    expect(screen.getByRole("region", { name: VERIFICATION_COPY.groupLabel })).toBeTruthy();
  });

  it("creates the session with the token once and reports success", async () => {
    const { onVerified, create } = renderCheck();
    await widgetCount(1);
    await act(async () => lastWidget().callback?.("tok-1"));
    expect(create).toHaveBeenCalledWith("tok-1");
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ ok: false, error: "turnstile_failed" } as const, VERIFICATION_COPY.rejected],
    [{ ok: false, error: "rate_limited" } as const, VERIFICATION_COPY.busy],
    [{ ok: false, error: "service_unavailable" } as const, VERIFICATION_COPY.maintenance],
    [{ ok: false, error: "failed" } as const, VERIFICATION_COPY.failed],
  ])("explains %o and retries with a fresh widget", async (result, message) => {
    const { onVerified, create } = renderCheck(result);
    await widgetCount(1);
    await act(async () => lastWidget().callback?.("tok-1"));
    expect(onVerified).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(turnstile.api.remove).toHaveBeenCalledWith("w1");

    await userEvent.click(screen.getByRole("button", { name: VERIFICATION_COPY.retry }));
    await widgetCount(2);
    expect(screen.getByRole("alert").textContent).toBe("");
    create.mockResolvedValueOnce({ ok: true, sessionExpiresAt: 1 });
    await act(async () => lastWidget().callback?.("tok-2"));
    expect(create).toHaveBeenLastCalledWith("tok-2");
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["expired-callback", VERIFICATION_COPY.expired],
    ["timeout-callback", VERIFICATION_COPY.timeout],
    ["error-callback", VERIFICATION_COPY.widgetError],
  ] as const)("handles the widget's %s with a plain-language retry", async (name, message) => {
    const { onVerified } = renderCheck();
    await widgetCount(1);
    await act(async () => {
      const handler = lastWidget()[name] as ((code?: string) => void) | undefined;
      handler?.("300030");
    });
    expect(screen.getByRole("alert").textContent).toBe(message);
    const retry = screen.getByRole("button", { name: VERIFICATION_COPY.retry });
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await widgetCount(2);
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("reports a script that fails to load", async () => {
    // happy-dom does not fetch external scripts: the load fails like a blocked or offline request.
    delete window.turnstile;
    renderCheck();
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(VERIFICATION_COPY.widgetError),
    );
    expect(document.querySelector(`script[src="${TURNSTILE_SCRIPT_URL}"]`)).toBeNull();
  });

  it("says verification is unavailable without a sitekey, and renders no widget", () => {
    render(<HumanCheck onVerified={() => {}} siteKey={null} />);
    expect(screen.getByRole("alert").textContent).toBe(VERIFICATION_COPY.unavailable);
    expect(turnstile.api.render).not.toHaveBeenCalled();
  });

  it("does not navigate if the check is gone before the session is created", async () => {
    let resolve: (r: CreateSessionResult) => void = () => {};
    const onVerified = vi.fn();
    const { unmount } = render(
      <HumanCheck
        onVerified={onVerified}
        siteKey={SITE_KEY}
        createSession={() => new Promise((r) => (resolve = r))}
      />,
    );
    await widgetCount(1);
    await act(async () => {
      lastWidget().callback?.("tok-1");
    });
    unmount();
    await act(async () => resolve({ ok: true, sessionExpiresAt: 1 }));
    expect(onVerified).not.toHaveBeenCalled();
  });
});

describe("LandingPage start flow", () => {
  it("runs the check only after consent and the CTA, and cancels it when consent is withdrawn", async () => {
    const onStart = vi.fn();
    render(
      <LandingPage
        onStart={onStart}
        verification={{
          siteKey: SITE_KEY,
          createSession: async () => ({ ok: true, sessionExpiresAt: 1 }),
        }}
      />,
    );
    expect(screen.queryByRole("region", { name: VERIFICATION_COPY.groupLabel })).toBeNull();
    await userEvent.click(screen.getByRole("checkbox"));
    expect(turnstile.api.render).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "はじめる" }));
    await widgetCount(1);

    await userEvent.click(screen.getByRole("checkbox"));
    expect(screen.queryByRole("region", { name: VERIFICATION_COPY.groupLabel })).toBeNull();
    expect(turnstile.api.remove).toHaveBeenCalledWith("w1");
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe("LandingPage outage", () => {
  it("shows the unavailable copy, not a rejection, when the server answers 503", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response(JSON.stringify({ error: "service_unavailable" }), { status: 503 }),
      ),
    );
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} verification={{ siteKey: SITE_KEY }} />);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "はじめる" }));
    await widgetCount(1);
    await act(async () => {
      lastWidget().callback?.("tok-1");
    });
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(VERIFICATION_COPY.maintenance),
    );
    expect(screen.getByRole("alert").textContent).not.toBe(VERIFICATION_COPY.rejected);
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe("loadTurnstile", () => {
  it("injects the explicit-render script from challenges.cloudflare.com once", async () => {
    delete window.turnstile;
    const appended: Node[] = [];
    vi.spyOn(document.head, "append").mockImplementation((...nodes) => {
      appended.push(...(nodes as Node[]));
    });
    const first = loadTurnstile();
    expect(loadTurnstile()).toBe(first);
    expect(appended).toHaveLength(1);
    const script = appended[0] as HTMLScriptElement;
    expect(script.src).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    );
    expect(script.async).toBe(true);

    const { api } = installTurnstile();
    script.dispatchEvent(new Event("load"));
    await expect(first).resolves.toBe(api);
  });
});

describe("resolveSiteKey", () => {
  it("defaults to the test sitekey only in development", () => {
    expect(resolveSiteKey(undefined, TURNSTILE_TEST_SITE_KEYS.pass)).toBe(
      TURNSTILE_TEST_SITE_KEYS.pass,
    );
    expect(resolveSiteKey(SITE_KEY, TURNSTILE_TEST_SITE_KEYS.pass)).toBe(SITE_KEY);
    expect(resolveSiteKey(undefined, null)).toBeNull();
    expect(resolveSiteKey("  ", null)).toBeNull();
    expect(resolveSiteKey(SITE_KEY, null)).toBe(SITE_KEY);
  });

  it.each(Object.values(TURNSTILE_TEST_SITE_KEYS))(
    "never uses the test sitekey %s in production",
    (key) => {
      expect(resolveSiteKey(key, null)).toBeNull();
    },
  );
});

describe("createSession", () => {
  function respond(body: unknown, status: number) {
    return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
  }

  it("posts the token as JSON to the same origin", async () => {
    const fetchFn = respond({ v: 1, sessionExpiresAt: 123 }, 201);
    await expect(createSession("tok", fetchFn)).resolves.toEqual({
      ok: true,
      sessionExpiresAt: 123,
    });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("/api/session");
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin" });
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({ turnstileToken: "tok" });
  });

  it.each([
    [403, "turnstile_failed", "turnstile_failed"],
    [429, "rate_limited", "rate_limited"],
    [503, "service_unavailable", "service_unavailable"],
    [403, "forbidden_origin", "failed"],
    [500, "internal_error", "failed"],
  ])("maps %i %s to %s", async (status, error, expected) => {
    await expect(createSession("tok", respond({ error }, status))).resolves.toEqual({
      ok: false,
      error: expected,
    });
  });

  it("treats network errors and unexpected bodies as a retryable failure", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("offline");
    });
    await expect(createSession("tok", offline)).resolves.toEqual({ ok: false, error: "failed" });
    await expect(createSession("tok", respond({ hello: 1 }, 201))).resolves.toEqual({
      ok: false,
      error: "failed",
    });
    const html = vi.fn<typeof fetch>(async () => new Response("<html>", { status: 502 }));
    await expect(createSession("tok", html)).resolves.toEqual({ ok: false, error: "failed" });
  });
});
