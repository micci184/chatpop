import { useEffect, useRef } from "react";
import { TURNSTILE_ACTION } from "../../../shared/turnstile";
import { turnstileLanguage } from "../../i18n/format";
import { useLocale } from "../../i18n/locale";
import { loadTurnstile } from "./loadTurnstile";

export type TurnstileWidgetProblem = "expired" | "timeout" | "error";

export interface TurnstileWidgetProps {
  siteKey: string;
  /** A fresh one-time token. Use it once, then remount the widget for another. */
  onToken: (token: string) => void;
  onProblem: (problem: TurnstileWidgetProblem) => void;
  /** The action the server expects for this check (default: starting a chat). */
  action?: string;
  className?: string;
}

/**
 * Explicitly rendered Turnstile widget. Mounting loads the script on demand; unmounting removes the widget.
 * `appearance: "interaction-only"` keeps it invisible unless Cloudflare needs the visitor to interact; the
 * widget's own iframe handles keyboard and screen-reader access. Remount (change `key`) to start over.
 */
export function TurnstileWidget({
  siteKey,
  onToken,
  onProblem,
  action = TURNSTILE_ACTION,
  className,
}: TurnstileWidgetProps) {
  const container = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onToken, onProblem });
  handlers.current = { onToken, onProblem };
  // The widget's language is set when it renders; a later switch does not restart a running check.
  const { locale } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;

  useEffect(() => {
    let cancelled = false;
    let remove: (() => void) | undefined;
    loadTurnstile().then(
      (turnstile) => {
        const element = container.current;
        if (cancelled || !element) return;
        try {
          const widgetId = turnstile.render(element, {
            sitekey: siteKey,
            action,
            language: turnstileLanguage(localeRef.current),
            size: "flexible",
            appearance: "interaction-only",
            "response-field": false,
            "refresh-expired": "manual",
            callback: (token) => handlers.current.onToken(token),
            "error-callback": () => {
              handlers.current.onProblem("error");
              return true; // handled: no console error from the widget
            },
            "expired-callback": () => handlers.current.onProblem("expired"),
            "timeout-callback": () => handlers.current.onProblem("timeout"),
          });
          remove = () => turnstile.remove(widgetId);
        } catch {
          handlers.current.onProblem("error");
        }
      },
      () => {
        if (!cancelled) handlers.current.onProblem("error");
      },
    );
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [siteKey, action]);

  return <div ref={container} className={className} />;
}
