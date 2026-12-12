import { useEffect, useId, useRef, useState } from "react";
import { documentTitle } from "../../config/branding";
import { Button } from "../components";
import {
  CANCELLED_COPY_I18N,
  ERROR_COPY_I18N,
  EXPIRED_COPY_I18N,
  HOME_LABEL_I18N,
  MATCHED_COPY_I18N,
  RETRY_LABEL_I18N,
  statusAnnouncement,
  WAITING_COPY_I18N,
} from "../features/matching/copy";
import { MatchingVisual, type MatchingVisualVariant } from "../features/matching/MatchingVisual";
import type { MatchingViewState, RetryIntent } from "../features/matching/matchingState";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { type Locale, useLocale } from "../i18n/locale";

/** Fallback for the match-found transition when `--motion-match` cannot be read (e.g. in tests). */
export const MATCH_TRANSITION_FALLBACK_MS = 320;

/**
 * How long the match-found transition plays before the chat takes over: the `--motion-match`
 * token from theme.css (which is already 0ms under Reduced Motion), and no delay at all when the
 * user prefers reduced motion.
 */
export function matchTransitionMs(reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  const token = getComputedStyle(document.documentElement)
    .getPropertyValue("--motion-match")
    .trim();
  const match = /^(\d+(?:\.\d+)?)(ms|s)$/.exec(token);
  if (!match) return MATCH_TRANSITION_FALLBACK_MS;
  return Number(match[1]) * (match[2] === "s" ? 1000 : 1);
}

export interface WaitingPageProps {
  /** Derived from server events with `matchingReducer`; the page holds no matching state itself. */
  state: MatchingViewState;
  /** The user asked to stop waiting: send `queue.cancel` and dispatch `local.cancel`. */
  onCancel: () => void;
  /**
   * The user asked to search again or to recover from an error. `intent` says what that means:
   * join again, verify again, take over from another tab, or reload (see `RetryIntent`).
   */
  onRetry: (intent: RetryIntent) => void;
  /** Back to the landing page. */
  onHome: () => void;
  /** Called once the match-found transition has played, to move on to the chat screen. */
  onMatchTransitionEnd?: (matchId: string) => void;
}

interface Content {
  visual: MatchingVisualVariant;
  title: string;
  body: string;
  primary: { label: string; onClick: () => void; variant: "primary" | "secondary" } | null;
  home: boolean;
  /** Focus the heading instead of the first action after entering this state. */
  focusHeading?: boolean;
}

function contentFor(
  state: MatchingViewState,
  { onCancel, onRetry }: Pick<WaitingPageProps, "onCancel" | "onRetry">,
  locale: Locale,
): Content {
  const waiting = WAITING_COPY_I18N[locale];
  switch (state.status) {
    case "waiting":
      return {
        visual: "searching",
        title: waiting.title,
        body: waiting.body,
        primary: {
          label: state.cancelling ? waiting.cancelling : waiting.cancel,
          onClick: onCancel,
          variant: "secondary",
        },
        home: false,
      };
    case "cancelled":
    case "expired": {
      const copy =
        state.status === "cancelled" ? CANCELLED_COPY_I18N[locale] : EXPIRED_COPY_I18N[locale];
      return {
        visual: "idle",
        ...copy,
        primary: {
          label: RETRY_LABEL_I18N[locale],
          onClick: () => onRetry("search"),
          variant: "primary",
        },
        home: true,
        // After the user's own cancel, a repeated Enter/Space must not start a new search at once.
        focusHeading: state.status === "cancelled",
      };
    }
    case "matched":
      return { visual: "matched", ...MATCHED_COPY_I18N[locale], primary: null, home: false };
    case "error": {
      const copy = ERROR_COPY_I18N[locale][state.kind];
      const retry = copy.retry;
      return {
        visual: "error",
        title: copy.title,
        body: copy.body,
        primary: retry
          ? { label: retry.label, onClick: () => onRetry(retry.intent), variant: "primary" }
          : null,
        home: copy.home,
      };
    }
  }
}

/**
 * Matchmaking screen (docs/ui-reference.png): a lime arc turning around a speech bubble and
 * "searching" copy, with cancel, expiry, error and match-found states. Shows no user counts and
 * no wait-time estimates. State changes are announced through a polite live region, and focus
 * moves to the next action (or to the heading when there is none) so it is never lost.
 */
export function WaitingPage({
  state,
  onCancel,
  onRetry,
  onHome,
  onMatchTransitionEnd,
}: WaitingPageProps) {
  const reducedMotion = useReducedMotion();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const { locale } = useLocale();
  const content = contentFor(state, { onCancel, onRetry }, locale);
  const cancelling = state.status === "waiting" && state.cancelling;
  useDocumentTitle(documentTitle(content.title));

  // The live region starts empty: on arrival the shell focuses the heading, which already reads
  // the state, so a filled region would be read a second time. Only later changes are announced.
  const currentAnnouncement = statusAnnouncement(state, locale);
  const mountAnnouncement = useRef<string | null>(currentAnnouncement);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (mountAnnouncement.current === null || currentAnnouncement !== mountAnnouncement.current) {
      mountAnnouncement.current = null;
      setAnnouncement(currentAnnouncement);
    }
  }, [currentAnnouncement]);

  // Move focus when the state changes (not on first render: the screen shell owns that).
  const previousStatus = useRef(state.status);
  const focusHeading = content.focusHeading === true;
  useEffect(() => {
    if (previousStatus.current === state.status) return;
    previousStatus.current = state.status;
    const action = focusHeading ? null : actionsRef.current?.querySelector("button");
    (action ?? headingRef.current)?.focus();
  }, [state.status, focusHeading]);

  const matchId = state.status === "matched" ? state.matchId : null;
  const onMatchTransitionEndRef = useRef(onMatchTransitionEnd);
  onMatchTransitionEndRef.current = onMatchTransitionEnd;
  useEffect(() => {
    if (matchId === null) return;
    const timer = window.setTimeout(
      () => onMatchTransitionEndRef.current?.(matchId),
      matchTransitionMs(reducedMotion),
    );
    return () => window.clearTimeout(timer);
  }, [matchId, reducedMotion]);

  return (
    <main
      aria-labelledby={headingId}
      className="flex min-h-dvh flex-col items-center bg-background safe-px pt-[max(2rem,env(safe-area-inset-top))] pb-[max(4rem,env(safe-area-inset-bottom))] text-center"
    >
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <div className="flex w-full max-w-content flex-1 flex-col items-center justify-center gap-8">
        <MatchingVisual variant={content.visual} reducedMotion={reducedMotion} />
        <div className="flex flex-col gap-2">
          <h1
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-title font-extrabold text-balance text-text [word-break:auto-phrase]"
          >
            {content.title}
          </h1>
          <p className="text-body text-balance text-muted [word-break:auto-phrase]">
            {content.body}
          </p>
        </div>
      </div>
      {/* Actions sit at the bottom, within thumb reach, as in the reference. */}
      {(content.primary || content.home) && (
        <div ref={actionsRef} className="mt-8 flex w-full max-w-64 flex-col gap-3">
          {content.primary && (
            <Button
              variant={content.primary.variant}
              size="lg"
              block
              aria-disabled={cancelling || undefined}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              onClick={cancelling ? undefined : content.primary.onClick}
            >
              {content.primary.label}
            </Button>
          )}
          {content.home && (
            <Button variant="ghost" block onClick={onHome}>
              {HOME_LABEL_I18N[locale]}
            </Button>
          )}
        </div>
      )}
    </main>
  );
}
