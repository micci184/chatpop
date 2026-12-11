import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components";
import {
  type CreateSessionResult,
  createSession as defaultCreateSession,
} from "../session/createSession";
import { VERIFICATION_COPY } from "./copy";
import { TURNSTILE_SITE_KEY } from "./siteKey";
import { TurnstileWidget, type TurnstileWidgetProblem } from "./TurnstileWidget";

type Phase =
  | { name: "checking" }
  | { name: "creating" }
  | { name: "retry"; message: string }
  | { name: "unavailable" };

const failureMessage: Record<Exclude<CreateSessionResult, { ok: true }>["error"], string> = {
  turnstile_failed: VERIFICATION_COPY.rejected,
  rate_limited: VERIFICATION_COPY.busy,
  service_unavailable: VERIFICATION_COPY.maintenance,
  failed: VERIFICATION_COPY.failed,
};

const problemMessage: Record<TurnstileWidgetProblem, string> = {
  expired: VERIFICATION_COPY.expired,
  timeout: VERIFICATION_COPY.timeout,
  error: VERIFICATION_COPY.widgetError,
};

export interface HumanCheckProps {
  /** Called once the session cookie has been issued. */
  onVerified: () => void;
  /** Overridable in tests. */
  siteKey?: string | null;
  createSession?: (token: string) => Promise<CreateSessionResult>;
}

/**
 * The start flow's human check (I-19): Turnstile widget → `POST /api/session` → `onVerified`.
 * Status changes are announced through a polite live region; problems use an alert and offer a retry
 * button, which remounts the widget for a fresh one-time token. Nothing here animates.
 */
export function HumanCheck({
  onVerified,
  siteKey = TURNSTILE_SITE_KEY,
  createSession = defaultCreateSession,
}: HumanCheckProps) {
  const [phase, setPhase] = useState<Phase>(
    siteKey ? { name: "checking" } : { name: "unavailable" },
  );
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const statusId = useId();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const handleToken = useCallback(
    async (token: string) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPhase({ name: "creating" });
      const result = await createSession(token);
      inFlight.current = false;
      // The user may have withdrawn consent meanwhile; never navigate from an unmounted check.
      if (!mounted.current) return;
      if (result.ok) onVerified();
      else setPhase({ name: "retry", message: failureMessage[result.error] });
    },
    [createSession, onVerified],
  );

  const handleProblem = useCallback((problem: TurnstileWidgetProblem) => {
    if (inFlight.current) return;
    setPhase({ name: "retry", message: problemMessage[problem] });
  }, []);

  const retry = () => {
    setAttempt((n) => n + 1);
    setPhase({ name: "checking" });
  };

  const status =
    phase.name === "checking"
      ? VERIFICATION_COPY.checking
      : phase.name === "creating"
        ? VERIFICATION_COPY.creating
        : "";
  const alert =
    phase.name === "retry"
      ? phase.message
      : phase.name === "unavailable"
        ? VERIFICATION_COPY.unavailable
        : "";

  return (
    <section
      aria-label={VERIFICATION_COPY.groupLabel}
      aria-describedby={statusId}
      className="mt-3 flex flex-col items-stretch gap-2"
    >
      <p
        id={statusId}
        role="status"
        className="text-center text-body text-balance text-muted [word-break:auto-phrase] empty:hidden"
      >
        {status}
      </p>
      <p
        role="alert"
        className="text-center text-body font-bold text-balance text-danger [word-break:auto-phrase] empty:hidden"
      >
        {alert}
      </p>
      {siteKey && phase.name !== "retry" && (
        <TurnstileWidget
          key={attempt}
          siteKey={siteKey}
          onToken={handleToken}
          onProblem={handleProblem}
          className="flex w-full justify-center"
        />
      )}
      {phase.name === "retry" && (
        <Button variant="secondary" onClick={retry} className="self-center">
          {VERIFICATION_COPY.retry}
        </Button>
      )}
    </section>
  );
}
