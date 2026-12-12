import { useEffect, useId, useRef, useState } from "react";
import { documentTitle } from "../../config/branding";
import { Button, StatusMark } from "../components";
import {
  APP_ERROR_COPY_I18N,
  type AppErrorKind,
  ERROR_HOME_LABEL_I18N,
  ERROR_RETRY_COPY_I18N,
} from "../features/errors/errorView";
import type { RetryIntent } from "../features/matching/matchingState";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useCopy } from "../i18n/locale";

export interface ErrorPageProps {
  /**
   * What went wrong, already reduced to a kind (`errorKindFor`). The page takes no message, code
   * or exception on purpose, so internal details cannot be rendered.
   */
  kind: AppErrorKind;
  /**
   * The user chose to recover; `intent` says how (verify again, take over this tab, reload, or
   * reconnect and search). Only ever called from a click: this page never retries by itself.
   */
  onRetry: (intent: RetryIntent) => void;
  /** Back to the landing page. */
  onHome: () => void;
  /**
   * Whether the retry button may be used now (default true). The connection owner (I-18) passes
   * false while the server asked to wait (`retryAfterMs` of `server_busy`, `Retry-After` of a 429;
   * `retryReadyAt` gives the time) and true afterwards. The page keeps no timer of its own and shows
   * no countdown.
   */
  retryAvailable?: boolean | undefined;
}

/**
 * Error screen (plan §8.3): a plain explanation of the cause and the next step. Maintenance
 * (emergency stop) offers no retry, and nothing reconnects automatically.
 */
export function ErrorPage({ kind, onRetry, onHome, retryAvailable = true }: ErrorPageProps) {
  const copy = useCopy(APP_ERROR_COPY_I18N)[kind];
  const retryCopy = useCopy(ERROR_RETRY_COPY_I18N);
  const homeLabel = useCopy(ERROR_HOME_LABEL_I18N);
  useDocumentTitle(documentTitle(copy.title));
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Focus the heading on mount (the App shell does the same on screen changes).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // Announce when a retry that had to wait becomes usable.
  const [announcement, setAnnouncement] = useState("");
  const previousAvailable = useRef(retryAvailable);
  useEffect(() => {
    if (previousAvailable.current === retryAvailable) return;
    previousAvailable.current = retryAvailable;
    setAnnouncement(retryAvailable ? retryCopy.ready : "");
  }, [retryAvailable, retryCopy.ready]);

  const waitId = useId();
  const retry = copy.retry;
  const waiting = retry !== null && !retryAvailable;
  return (
    <main
      aria-labelledby={headingId}
      className="flex min-h-dvh flex-col items-center bg-background safe-px pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-center"
    >
      <div className="flex w-full max-w-content flex-1 flex-col items-center justify-center gap-8">
        <StatusMark variant="alert" />
        <div className="flex flex-col gap-2">
          <h1
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-title font-extrabold text-balance text-text [word-break:auto-phrase]"
          >
            {copy.title}
          </h1>
          <p className="text-body text-balance text-muted [word-break:auto-phrase]">{copy.body}</p>
        </div>
      </div>
      {(retry || copy.home) && (
        <div className="mt-8 flex w-full max-w-80 flex-col gap-2">
          {retry && (
            <Button
              size="lg"
              block
              aria-disabled={waiting || undefined}
              aria-describedby={waiting ? waitId : undefined}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              onClick={waiting ? undefined : () => onRetry(retry.intent)}
            >
              {retry.label}
            </Button>
          )}
          {retry && (
            // Keeps two lines when empty (the hint wraps on phones), so nothing jumps when retrying is possible.
            <p
              id={waitId}
              className="min-h-[2lh] text-body text-balance text-muted [word-break:auto-phrase]"
            >
              {waiting ? retryCopy.wait : ""}
            </p>
          )}
          {copy.home && (
            <Button variant={retry ? "ghost" : "secondary"} block onClick={onHome}>
              {homeLabel}
            </Button>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </main>
  );
}
