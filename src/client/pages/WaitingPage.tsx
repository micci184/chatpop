import { useEffect, useId, useRef } from "react";
import { Button } from "../components";
import {
  CANCELLED_COPY,
  ERROR_COPY,
  EXPIRED_COPY,
  HOME_LABEL,
  MATCHED_COPY,
  RETRY_LABEL,
  statusAnnouncement,
  WAITING_COPY,
} from "../features/matching/copy";
import { MatchingVisual, type MatchingVisualVariant } from "../features/matching/MatchingVisual";
import type { MatchingViewState } from "../features/matching/matchingState";
import { useReducedMotion } from "../hooks/useReducedMotion";

/** Length of the match-found transition; keep equal to `--motion-match` in theme.css. */
export const MATCH_TRANSITION_MS = 320;

export interface WaitingPageProps {
  /** Derived from server events with `matchingReducer`; the page holds no matching state itself. */
  state: MatchingViewState;
  /** The user asked to stop waiting: send `queue.cancel` and dispatch `local.cancel`. */
  onCancel: () => void;
  /** The user asked to search again (or to recover from an error): the caller decides how. */
  onRetry: () => void;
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
}

function contentFor(
  state: MatchingViewState,
  { onCancel, onRetry }: Pick<WaitingPageProps, "onCancel" | "onRetry">,
): Content {
  switch (state.status) {
    case "waiting":
      return {
        visual: "searching",
        title: WAITING_COPY.title,
        body: WAITING_COPY.body,
        primary: {
          label: state.cancelling ? WAITING_COPY.cancelling : WAITING_COPY.cancel,
          onClick: onCancel,
          variant: "secondary",
        },
        home: false,
      };
    case "cancelled":
    case "expired": {
      const copy = state.status === "cancelled" ? CANCELLED_COPY : EXPIRED_COPY;
      return {
        visual: "idle",
        ...copy,
        primary: { label: RETRY_LABEL, onClick: onRetry, variant: "primary" },
        home: true,
      };
    }
    case "matched":
      return { visual: "matched", ...MATCHED_COPY, primary: null, home: false };
    case "error": {
      const copy = ERROR_COPY[state.kind];
      return {
        visual: "error",
        title: copy.title,
        body: copy.body,
        primary: copy.retryLabel
          ? { label: copy.retryLabel, onClick: onRetry, variant: "primary" }
          : null,
        home: copy.home,
      };
    }
  }
}

/**
 * Matchmaking screen (plan §8.3): pale purple background, a gently bobbing speech bubble and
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
  const content = contentFor(state, { onCancel, onRetry });
  const cancelling = state.status === "waiting" && state.cancelling;

  // Move focus when the state changes (not on first render: the screen shell owns that).
  const previousStatus = useRef(state.status);
  useEffect(() => {
    if (previousStatus.current === state.status) return;
    previousStatus.current = state.status;
    (actionsRef.current?.querySelector("button") ?? headingRef.current)?.focus();
  }, [state.status]);

  const matchId = state.status === "matched" ? state.matchId : null;
  const onMatchTransitionEndRef = useRef(onMatchTransitionEnd);
  onMatchTransitionEndRef.current = onMatchTransitionEnd;
  useEffect(() => {
    if (matchId === null) return;
    const timer = window.setTimeout(
      () => onMatchTransitionEndRef.current?.(matchId),
      MATCH_TRANSITION_MS,
    );
    return () => window.clearTimeout(timer);
  }, [matchId]);

  return (
    <main
      aria-labelledby={headingId}
      className="flex min-h-dvh flex-col items-center justify-center bg-accent px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-center"
    >
      <p role="status" className="sr-only">
        {statusAnnouncement(state)}
      </p>
      <div className="flex w-full max-w-content flex-col items-center gap-8">
        <MatchingVisual variant={content.visual} reducedMotion={reducedMotion} />
        <div className="flex flex-col gap-2">
          <h1
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-title font-extrabold text-balance text-primary [word-break:auto-phrase]"
          >
            {content.title}
          </h1>
          <p className="text-body text-balance text-text [word-break:auto-phrase]">
            {content.body}
          </p>
        </div>
        {(content.primary || content.home) && (
          <div ref={actionsRef} className="flex w-full max-w-80 flex-col gap-3">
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
                {HOME_LABEL}
              </Button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
