import { Check, CloudOff, RefreshCw } from "lucide-react";
import { type ReactNode, useCallback, useId, useRef, useState } from "react";
import { PASSPORT_TURNSTILE_ACTION } from "../../../shared/turnstile";
import { Button } from "../../components";
import { useCopy } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { VERIFICATION_COPY_I18N } from "../turnstile/copy";
import { TURNSTILE_SITE_KEY } from "../turnstile/siteKey";
import { TurnstileWidget, type TurnstileWidgetProblem } from "../turnstile/TurnstileWidget";
import { PASSPORT_COPY } from "./copy";

/** Page frame shared by `/passport` and `/passport/settings`: the legal pages' width and safe-area padding. */
export function PassportFrame({ children }: { children: ReactNode }) {
  return (
    <div className="@container mx-auto flex min-h-dvh w-full max-w-content flex-col gap-8 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(2.5rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))]">
      {children}
    </div>
  );
}

/**
 * An on / off switch (`role="switch"`): the label, the state as text ("On" / "Off", not only the knob's
 * position or color) and an optional explanation tied with `aria-describedby`.
 */
export function Switch({
  checked,
  label,
  hint,
  onChange,
}: {
  checked: boolean;
  label: string;
  hint?: string | undefined;
  onChange: (checked: boolean) => void;
}) {
  const copy = useCopy(PASSPORT_COPY);
  const hintId = useId();
  return (
    <div className="flex flex-col">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint ? hintId : undefined}
        onClick={() => onChange(!checked)}
        className={cx(
          "tap-target -mx-2 flex items-center justify-between gap-4 rounded-control px-2 py-2 text-left",
          "cursor-pointer transition-colors ease-standard duration-fast hover:bg-accent",
        )}
      >
        <span className="font-display text-lead font-extrabold text-primary">{label}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-body text-muted" aria-hidden="true">
            {checked ? copy.switchOn : copy.switchOff}
          </span>
          <span
            aria-hidden="true"
            className={cx(
              "relative inline-flex h-8 w-14 items-center rounded-pill border-2",
              checked ? "border-primary bg-brand" : "border-border bg-accent",
            )}
          >
            <span
              className={cx(
                "absolute size-6 rounded-pill transition-[left] ease-standard duration-fast",
                checked ? "left-[calc(100%-1.625rem)] bg-primary" : "left-0.5 bg-muted",
              )}
            />
          </span>
        </span>
      </button>
      {hint && (
        <p id={hintId} className="text-body text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** The thin rule between the Passport pages' groups. */
export function Divider() {
  return <hr className="m-0 border-0 border-t border-border/40" />;
}

/** A 44px round icon button-link for the Passport pages' top bar; the name is for screen readers. */
export const iconLinkClass = cx(
  "tap-target inline-grid size-11 place-items-center rounded-pill text-primary",
  "transition-colors ease-standard duration-fast hover:bg-accent",
);

export type SyncState = "off" | "synced" | "pending" | "unavailable";

/** The backup state as a badge: an icon shape and words, never color alone. */
export function SyncBadge({ state }: { state: SyncState }) {
  const copy = useCopy(PASSPORT_COPY);
  const icon =
    state === "synced" ? (
      <Check aria-hidden="true" className="size-4" />
    ) : state === "pending" ? (
      <RefreshCw aria-hidden="true" className="size-4" />
    ) : (
      <CloudOff aria-hidden="true" className="size-4" />
    );
  const text = {
    off: copy.statusOff,
    synced: copy.statusSynced,
    pending: copy.statusPending,
    unavailable: copy.statusUnavailable,
  }[state];
  return (
    <span
      className={cx(
        "inline-flex items-center gap-2 rounded-pill border px-3 py-1 text-body font-bold",
        state === "synced"
          ? "border-transparent bg-brand text-on-brand"
          : "border-border bg-surface text-text",
      )}
    >
      {icon}
      {text}
    </span>
  );
}

type CheckProblem = "expired" | "timeout" | "widgetError" | "unavailable";

const problemKey: Record<TurnstileWidgetProblem, CheckProblem> = {
  expired: "expired",
  timeout: "timeout",
  error: "widgetError",
};

/**
 * The human check before creating or restoring a backup (Turnstile action `passport`). Hands over one
 * fresh token per success; on a problem it shows why and a retry button that remounts the widget.
 */
export function PassportCheck({
  onToken,
  siteKey = TURNSTILE_SITE_KEY,
}: {
  onToken: (token: string) => void;
  siteKey?: string | null | undefined;
}) {
  const copy = useCopy(VERIFICATION_COPY_I18N);
  const [attempt, setAttempt] = useState(0);
  const [problem, setProblem] = useState<CheckProblem | null>(siteKey ? null : "unavailable");
  const used = useRef(false);
  const handleToken = useCallback(
    (token: string) => {
      if (used.current) return;
      used.current = true;
      onToken(token);
    },
    [onToken],
  );
  const handleProblem = useCallback((p: TurnstileWidgetProblem) => setProblem(problemKey[p]), []);
  return (
    <div className="flex flex-col items-stretch gap-2">
      <p role="status" className="text-body text-muted empty:hidden">
        {problem === null ? copy.checking : ""}
      </p>
      <p role="alert" className="font-bold text-danger empty:hidden">
        {problem === null ? "" : copy[problem]}
      </p>
      {siteKey && problem === null && (
        <TurnstileWidget
          key={attempt}
          siteKey={siteKey}
          action={PASSPORT_TURNSTILE_ACTION}
          onToken={handleToken}
          onProblem={handleProblem}
          className="flex w-full justify-center"
        />
      )}
      {siteKey && problem !== null && (
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => {
            used.current = false;
            setProblem(null);
            setAttempt((n) => n + 1);
          }}
        >
          {copy.retry}
        </Button>
      )}
    </div>
  );
}
