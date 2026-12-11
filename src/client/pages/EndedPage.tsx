import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { ReportReason } from "../../shared/types";
import { Button, Card } from "../components";
import { FlagIcon, PartnerIcon } from "../features/chat/icons";
import {
  ENDED_ACTIONS,
  ENDED_COPY,
  type EndReason,
  initialSafetyStatus,
  type RequeueStatus,
  SAFETY_SECTION_COPY,
  type SafetyActionStatus,
} from "../features/ended/endedView";
import { BlockDialog } from "../features/safety/BlockDialog";
import { ReportDialog } from "../features/safety/ReportDialog";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { cx } from "../lib/cx";

export interface EndedPageProps {
  /** Why the chat ended (`chat.ended` reason, or `connection_lost`). */
  reason: EndReason;
  /** Whether "search again" may be used now; driven by I-18 (see `RequeueStatus`). */
  requeue: RequeueStatus;
  /** The user asked to search again: send `queue.join`. Never called automatically. */
  onSearchAgain: () => void;
  /** Back to the landing page (client-only; the server stays ENDED). */
  onHome: () => void;
  /** Block progress for the last partner. Defaults to `initialSafetyStatus(reason).block`. */
  blockStatus?: SafetyActionStatus;
  /** Report progress for the last partner. Defaults to `initialSafetyStatus(reason).report`. */
  reportStatus?: SafetyActionStatus;
  /** The user confirmed blocking the last partner (`chat.block`, I-21). */
  onBlock: () => void;
  /** The user submitted a report about the last partner (`chat.report`, I-21). */
  onReport: (reason: ReportReason) => void;
}

const disabledClass = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/**
 * End screen (plan §8.3): pink background, the end reason in plain words, "search again" and
 * "home". Nothing starts a new chat by itself. The last partner can still be reported or blocked
 * while this screen is shown (protocol §4: the server keeps `lastMatchId` until the next
 * `queue.join`).
 */
export function EndedPage({
  reason,
  requeue,
  onSearchAgain,
  onHome,
  blockStatus,
  reportStatus,
  onBlock,
  onReport,
}: EndedPageProps) {
  const copy = ENDED_COPY[reason];
  useDocumentTitle(`${copy.title} | chatpop`);
  const defaults = initialSafetyStatus(reason);
  const block = blockStatus ?? defaults.block;
  const report = reportStatus ?? defaults.report;

  const headingId = useId();
  const cooldownId = useId();
  const safetyHeadingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const safetyHeadingRef = useRef<HTMLHeadingElement>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  // Focus the heading on mount, so the reason is read first (the App shell does the same).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // Announce when "search again" becomes usable after the cooldown; nothing is announced otherwise.
  const [requeueAnnouncement, setRequeueAnnouncement] = useState("");
  const previousRequeue = useRef(requeue);
  useEffect(() => {
    if (previousRequeue.current === requeue) return;
    const wasCoolingDown = previousRequeue.current === "cooldown";
    previousRequeue.current = requeue;
    setRequeueAnnouncement(wasCoolingDown && requeue === "ready" ? ENDED_ACTIONS.ready : "");
  }, [requeue]);

  // A finished block / report removes its button. Keep focus in the section instead of on <body>.
  const settled = `${block}/${report}`;
  const previousSettled = useRef(settled);
  useEffect(() => {
    if (previousSettled.current === settled) return;
    previousSettled.current = settled;
    const active = document.activeElement;
    if (!active || active === document.body) safetyHeadingRef.current?.focus();
  }, [settled]);

  const searchDisabled = requeue !== "ready";
  const safetyUnavailable = block === "unavailable" && report === "unavailable";

  return (
    <main
      aria-labelledby={headingId}
      className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-center"
    >
      <div className="flex w-full max-w-content flex-col items-center gap-8">
        <span className="grid size-20 place-items-center rounded-pill bg-surface text-primary shadow-soft">
          <PartnerIcon className="size-12" />
        </span>

        <div className="flex flex-col gap-2">
          <h1
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-title font-extrabold text-balance text-primary [word-break:auto-phrase]"
          >
            {copy.title}
          </h1>
          <p className="text-body text-balance text-text [word-break:auto-phrase]">{copy.body}</p>
        </div>

        <div className="flex w-full max-w-80 flex-col gap-3">
          <Button
            size="lg"
            block
            aria-disabled={searchDisabled || undefined}
            aria-describedby={requeue === "cooldown" ? cooldownId : undefined}
            className={disabledClass}
            onClick={searchDisabled ? undefined : onSearchAgain}
          >
            {requeue === "joining" ? ENDED_ACTIONS.joining : ENDED_ACTIONS.searchAgain}
          </Button>
          {requeue === "cooldown" && (
            <p id={cooldownId} className="text-body text-text">
              {ENDED_ACTIONS.cooldown}
            </p>
          )}
          <Button variant="ghost" block onClick={onHome}>
            {ENDED_ACTIONS.home}
          </Button>
          <p role="status" className="sr-only">
            {requeueAnnouncement}
          </p>
        </div>

        <Card as="section" aria-labelledby={safetyHeadingId} className="w-full text-left">
          <h2
            id={safetyHeadingId}
            ref={safetyHeadingRef}
            tabIndex={-1}
            className="text-lead font-bold text-primary"
          >
            {SAFETY_SECTION_COPY.title}
          </h2>
          {safetyUnavailable ? (
            <p className="mt-2 text-body text-text">{SAFETY_SECTION_COPY.unavailable}</p>
          ) : (
            <>
              <p className="mt-2 text-body text-text">{SAFETY_SECTION_COPY.body}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <SafetyButton
                  status={report}
                  label={SAFETY_SECTION_COPY.report}
                  icon={<FlagIcon className="size-5 shrink-0 text-danger" />}
                  onClick={() => setReportOpen(true)}
                />
                <SafetyButton
                  status={block}
                  label={SAFETY_SECTION_COPY.block}
                  onClick={() => setBlockOpen(true)}
                />
              </div>
            </>
          )}
          {/* Always rendered so progress and results are announced when they change. */}
          <div role="status">
            {statusLine(report, "report")}
            {/* After `chat.ended{blocked}` the title already says so. */}
            {reason !== "blocked" && statusLine(block, "block")}
          </div>
        </Card>
      </div>

      <ReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        onSubmit={(value) => {
          setReportOpen(false);
          onReport(value);
        }}
      />
      <BlockDialog
        open={blockOpen}
        chatActive={false}
        onClose={() => setBlockOpen(false)}
        onConfirm={() => {
          setBlockOpen(false);
          onBlock();
        }}
      />
    </main>
  );
}

function SafetyButton({
  status,
  label,
  icon,
  onClick,
}: {
  status: SafetyActionStatus;
  label: string;
  icon?: ReactNode;
  onClick: () => void;
}) {
  if (status === "done" || status === "unavailable") return null;
  const busy = status === "sending";
  return (
    <Button
      variant="secondary"
      shape="rounded"
      aria-disabled={busy || undefined}
      className={cx("flex-1 whitespace-nowrap", disabledClass)}
      onClick={busy ? undefined : onClick}
    >
      {icon}
      {label}
    </Button>
  );
}

function statusLine(status: SafetyActionStatus, kind: "report" | "block") {
  const c = SAFETY_SECTION_COPY;
  const text =
    kind === "report"
      ? { sending: c.reportSending, done: c.reportDone, failed: c.reportFailed }
      : { sending: c.blockSending, done: c.blockDone, failed: c.blockFailed };
  if (status !== "sending" && status !== "done" && status !== "failed") return null;
  return (
    <p
      key={kind}
      className={cx("mt-3 text-body", status === "failed" ? "font-bold text-danger" : "text-text")}
    >
      {text[status]}
    </p>
  );
}
