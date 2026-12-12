import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components";
import { useCopy } from "../../i18n/locale";
import {
  type CreateSessionResult,
  createSession as defaultCreateSession,
} from "../session/createSession";
import { VERIFICATION_COPY_I18N } from "./copy";
import { TURNSTILE_SITE_KEY } from "./siteKey";
import { TurnstileWidget, type TurnstileWidgetProblem } from "./TurnstileWidget";

type VerificationMessage = keyof typeof VERIFICATION_COPY_I18N.ja;

/** The message is kept as a key, so it follows a language switch while shown. */
type Phase =
  | { name: "checking" }
  | { name: "creating" }
  | { name: "retry"; message: VerificationMessage }
  | { name: "unavailable" };

const failureMessage: Record<
  Exclude<CreateSessionResult, { ok: true }>["error"],
  VerificationMessage
> = {
  turnstile_failed: "rejected",
  rate_limited: "busy",
  service_unavailable: "maintenance",
  failed: "failed",
};

const problemMessage: Record<TurnstileWidgetProblem, VerificationMessage> = {
  expired: "expired",
  timeout: "timeout",
  error: "widgetError",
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
  const copy = useCopy(VERIFICATION_COPY_I18N);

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
    phase.name === "checking" ? copy.checking : phase.name === "creating" ? copy.creating : "";
  const alert =
    phase.name === "retry"
      ? copy[phase.message]
      : phase.name === "unavailable"
        ? copy.unavailable
        : "";

  return (
    <section
      aria-label={copy.groupLabel}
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
          {copy.retry}
        </Button>
      )}
    </section>
  );
}
