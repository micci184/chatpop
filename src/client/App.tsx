import { lazy, type ReactNode, Suspense, useEffect, useRef } from "react";
import { PASSPORT } from "../config/passport";
import { CONTACT_PAGE, PRIVACY, TERMS } from "./features/legal/content";
import { syncPassport } from "./features/passport/backup";
import { ChatScreen } from "./features/session/ChatScreen";
import { type ChatFlow, type ChatFlowOptions, useChatFlow } from "./features/session/useChatFlow";
import { useScreenFocus } from "./hooks/useScreenFocus";
import { LocaleProvider } from "./i18n/locale";
import { EndedPage } from "./pages/EndedPage";
import { ErrorPage } from "./pages/ErrorPage";
import { LandingPage, type LandingPageProps } from "./pages/LandingPage";
import { LegalPage } from "./pages/LegalPage";
import { WaitingPage } from "./pages/WaitingPage";

/*
 * App shell: picks what to render with no router dependency.
 *
 * 1. Static pages are chosen by URL path (`staticPages`). They are reached by plain links; the
 *    Static Assets SPA fallback serves index.html for any path, so a full page load is enough.
 * 2. The chat flow lives on `/` and switches screens through in-memory state: the client state
 *    machine of `useChatFlow` (features/session, docs/client-state.md), which owns the WebSocket.
 *    These screens are not deep-linkable on purpose: matching state belongs to the server, and a
 *    reload always returns to the landing page. Any other path is rewritten to `/`
 *    (history.replaceState).
 * 3. On every screen change, focus moves to the new screen's <h1> (`useScreenFocus`), which also
 *    makes screen readers announce the new screen; keyboard users are never left on <body>. Each
 *    screen must therefore render exactly one <h1>, and set its own title with `useDocumentTitle`.
 *    See docs/accessibility.md.
 *
 * Pages stay props-only: the landing page runs Turnstile and creates the session before calling
 * `onStart` (I-19); everything after that is wired here from `useChatFlow`.
 * The dev-only component gallery stays at `/?gallery` (see main.tsx).
 */
function renderFlow(flow: ChatFlow, verification: LandingPageProps["verification"]): ReactNode {
  const { state } = flow;
  switch (state.screen) {
    case "landing":
      return <LandingPage onStart={flow.start} verification={verification} />;
    case "waiting":
      return (
        <WaitingPage
          state={state.matching}
          onCancel={flow.cancel}
          onRetry={flow.retry}
          onHome={flow.home}
          onMatchTransitionEnd={flow.matchShown}
        />
      );
    case "chat":
      return (
        <ChatScreen
          key={state.matchId}
          matchId={state.matchId}
          partner={flow.partner}
          send={flow.sendChat}
          subscribe={flow.subscribeChat}
          safety={state.safety}
          onBlock={flow.block}
          onReport={flow.report}
          onNext={flow.next}
        />
      );
    case "ended":
      return (
        <EndedPage
          key={state.matchId}
          reason={state.reason}
          requeue={state.requeue}
          partingWords={flow.partingWords}
          blockStatus={state.safety.block}
          reportStatus={state.safety.report}
          onSearchAgain={flow.searchAgain}
          onHome={flow.home}
          onBlock={flow.block}
          onReport={flow.report}
        />
      );
    case "error":
      return (
        <ErrorPage
          key={state.kind}
          kind={state.kind}
          retryAvailable={state.retryAvailable}
          onRetry={flow.retry}
          onHome={flow.home}
        />
      );
  }
}

const PassportPage = lazy(() =>
  import("./pages/PassportPage").then((m) => ({ default: m.PassportPage })),
);
const PassportSettingsPage = lazy(() =>
  import("./pages/PassportSettingsPage").then((m) => ({ default: m.PassportSettingsPage })),
);

const staticPages: Record<string, () => ReactNode> = {
  "/terms": () => <LegalPage document={TERMS} />,
  "/privacy": () => <LegalPage document={PRIVACY} />,
  "/contact": () => <LegalPage document={CONTACT_PAGE} />,
  // POP Passport (PASS-04): two static pages, only when Passport is on in this build. Loaded on demand, so
  // the chat's own bundle does not carry them.
  ...(PASSPORT.enabled && {
    "/passport": () => (
      <Suspense>
        <PassportPage />
      </Suspense>
    ),
    "/passport/settings": () => (
      <Suspense>
        <PassportSettingsPage />
      </Suspense>
    ),
  }),
};

export interface AppProps {
  /** Path to render; defaults to the current location (overridable in tests). */
  path?: string;
  /** Test seams for the connection (socket, preflight, reload). */
  flow?: ChatFlowOptions;
  /** Test seams for the landing page's human check. */
  verification?: LandingPageProps["verification"];
}

export function App({ path = window.location.pathname, flow, verification }: AppProps) {
  const normalized = path.replace(/\/+$/, "") || "/";
  const staticPage = staticPages[normalized];
  return (
    <LocaleProvider>
      {staticPage ? (
        staticPage()
      ) : (
        <Flow redirectToRoot={normalized !== "/"} options={flow} verification={verification} />
      )}
    </LocaleProvider>
  );
}

function Flow({
  redirectToRoot,
  options,
  verification,
}: {
  redirectToRoot: boolean;
  options: ChatFlowOptions | undefined;
  verification: LandingPageProps["verification"];
}) {
  const flow = useChatFlow(options);
  const container = useRef<HTMLDivElement>(null);
  useScreenFocus(container, flow.state.screen);

  useEffect(() => {
    if (redirectToRoot) window.history.replaceState(null, "", "/");
  }, [redirectToRoot]);

  // Upload whatever the Passport backup still has queued from an earlier visit (PASS-03). Does nothing
  // when the backup is off or nothing is queued; failures stay queued for the next try.
  useEffect(() => {
    void syncPassport();
  }, []);

  return <div ref={container}>{renderFlow(flow, verification)}</div>;
}
