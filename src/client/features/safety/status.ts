import type { Locale } from "../../i18n/locale";
import { SAFETY_STATUS_COPY_I18N } from "./copy";

/**
 * Progress of one block or report for a partner (wired to `chat.block` / `chat.report` and their
 * acks by I-21). Used by the chat screen (current partner) and the end screen (last partner):
 * - `available`: can be started
 * - `sending`: the intent was sent and the ack (`chat.blocked` / `chat.reported`) has not arrived
 * - `done`: acknowledged. For a report this implies nothing about its outcome (protocol §5).
 *   The same match is not reported or blocked twice.
 * - `failed`: rejected (e.g. `rate_limited`, `stale_match`); may be tried again
 * - `unavailable`: no match to act on (e.g. after `connection_lost`)
 */
export type SafetyActionStatus = "available" | "sending" | "done" | "failed" | "unavailable";

export type SafetyAction = "report" | "block";

/** Whether the entry point for an action is usable (not while sending, not twice). */
export function canStartSafetyAction(status: SafetyActionStatus): boolean {
  return status === "available" || status === "failed";
}

/** The progress / result line to show and announce, or null when there is nothing to say. */
export function safetyStatusText(
  action: SafetyAction,
  status: SafetyActionStatus,
  locale: Locale = "ja",
): string | null {
  const c = SAFETY_STATUS_COPY_I18N[locale];
  switch (status) {
    case "sending":
      return action === "report" ? c.reportSending : c.blockSending;
    case "done":
      return action === "report" ? c.reportDone : c.blockDone;
    case "failed":
      return action === "report" ? c.reportFailed : c.blockFailed;
    default:
      return null;
  }
}
