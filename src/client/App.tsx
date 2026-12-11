import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button, Card } from "./components";
import type { ScreenName } from "./features/session/screens";
import { useDocumentTitle } from "./hooks/useDocumentTitle";
import { LandingPage } from "./pages/LandingPage";
import { LegalPlaceholderPage } from "./pages/LegalPlaceholderPage";

/*
 * App shell: picks what to render with no router dependency.
 *
 * 1. Static pages are chosen by URL path (`staticPages`). They are reached by plain links; the
 *    Static Assets SPA fallback serves index.html for any path, so a full page load is enough.
 * 2. The chat flow lives on `/` and switches screens through in-memory view state
 *    (`ScreenName` in features/session/screens.ts + the `screens` map below). These screens are
 *    not deep-linkable on purpose: matching state belongs to the server, and a reload always
 *    returns to the landing page. Any other path is rewritten to `/` (history.replaceState).
 * 3. On every screen change, focus moves to the new screen's <h1> so keyboard and screen-reader
 *    users are not left on <body>. Each screen must therefore render exactly one <h1>, and set its
 *    own title with `useDocumentTitle`.
 *
 * EXTENSION POINT — adding a flow screen (waiting I-14, chat I-15, ended/error I-16):
 *   - add its name to `ScreenName`,
 *   - replace / add its entry in `screens` with `(go) => <YourPage … />`, calling `go("…")` to
 *     move on.
 * The landing page runs Turnstile and creates the session before calling `onStart` (I-19); the
 * WebSocket connection and its state machine are wired here by I-18, not in pages.
 * The dev-only component gallery stays at `/?gallery` (see main.tsx).
 */
type Go = (screen: ScreenName) => void;

const screens: Record<ScreenName, (go: Go) => ReactNode> = {
  landing: (go) => <LandingPage onStart={() => go("waiting")} />,
  // Placeholders until I-18 wires the I-14 / I-15 / I-16 pages (they need connection state).
  waiting: (go) => <PendingScreen name="待機画面" onBack={() => go("landing")} />,
  chat: (go) => <PendingScreen name="チャット画面" onBack={() => go("landing")} />,
  ended: (go) => <PendingScreen name="終了画面" onBack={() => go("landing")} />,
  error: (go) => <PendingScreen name="エラー画面" onBack={() => go("landing")} />,
};

const staticPages: Record<string, () => ReactNode> = {
  "/terms": () => <LegalPlaceholderPage title="利用規約" />,
  "/privacy": () => <LegalPlaceholderPage title="プライバシーポリシー" />,
};

export interface AppProps {
  /** Path to render; defaults to the current location (overridable in tests). */
  path?: string;
}

export function App({ path = window.location.pathname }: AppProps) {
  const normalized = path.replace(/\/+$/, "") || "/";
  const staticPage = staticPages[normalized];
  if (staticPage) return <>{staticPage()}</>;
  return <Flow redirectToRoot={normalized !== "/"} />;
}

function Flow({ redirectToRoot }: { redirectToRoot: boolean }) {
  const [screen, setScreen] = useState<ScreenName>("landing");
  const container = useRef<HTMLDivElement>(null);
  const previousScreen = useRef(screen);

  useEffect(() => {
    if (redirectToRoot) window.history.replaceState(null, "", "/");
  }, [redirectToRoot]);

  useEffect(() => {
    // Keep the browser's initial focus on page load; move it only when the screen changes.
    if (previousScreen.current === screen) return;
    previousScreen.current = screen;
    const heading = container.current?.querySelector("h1");
    if (!heading) return;
    heading.setAttribute("tabindex", "-1");
    heading.focus();
  }, [screen]);

  return <div ref={container}>{screens[screen](setScreen)}</div>;
}

/** Temporary stand-in for flow screens that have not been implemented yet. */
function PendingScreen({ name, onBack }: { name: string; onBack: () => void }) {
  useDocumentTitle(`${name} | chatpop`);
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-content place-items-center px-4">
      <Card className="flex w-full flex-col items-center gap-4 text-center">
        <h1 className="font-display text-title font-extrabold text-primary">{name}は準備中です</h1>
        <Button variant="secondary" onClick={onBack}>
          トップへ戻る
        </Button>
      </Card>
    </main>
  );
}
