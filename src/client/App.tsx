import { type ReactNode, useState } from "react";
import { Button, Card } from "./components";
import { LandingPage } from "./pages/LandingPage";
import { LegalPlaceholderPage } from "./pages/LegalPlaceholderPage";

/*
 * App shell: picks what to render with no router dependency.
 *
 * 1. Static pages are chosen by URL path (`staticPages`). They are reached by plain links; the
 *    Static Assets SPA fallback serves index.html for any path, so a full page load is enough.
 * 2. The chat flow lives on `/` and switches screens through in-memory view state
 *    (`ScreenName` + `screens`). These screens are not deep-linkable on purpose: matching state
 *    belongs to the server, and a reload always returns to the landing page.
 *
 * EXTENSION POINT — adding a flow screen (e.g. waiting I-14, chat I-15):
 *   - keep its name in `ScreenName`,
 *   - replace its entry in `screens` with `(go) => <YourPage … />`, calling `go("…")` to move on.
 * Server wiring (session, Turnstile, WebSocket) is added here later by I-18/I-19, not in pages.
 * The dev-only component gallery stays at `/?gallery` (see main.tsx).
 */
export type ScreenName = "landing" | "waiting" | "chat";
type Go = (screen: ScreenName) => void;

const screens: Record<ScreenName, (go: Go) => ReactNode> = {
  landing: (go) => <LandingPage onStart={() => go("waiting")} />,
  // Placeholders until I-14 / I-15 plug their pages in.
  waiting: (go) => <PendingScreen name="待機画面" onBack={() => go("landing")} />,
  chat: (go) => <PendingScreen name="チャット画面" onBack={() => go("landing")} />,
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
  const [screen, setScreen] = useState<ScreenName>("landing");
  const staticPage = staticPages[path.replace(/\/+$/, "") || "/"];
  if (staticPage) return <>{staticPage()}</>;
  return <>{screens[screen](setScreen)}</>;
}

/** Temporary stand-in for flow screens that have not been implemented yet. */
function PendingScreen({ name, onBack }: { name: string; onBack: () => void }) {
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
