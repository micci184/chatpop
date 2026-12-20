import { useEffect, useId, useRef, useState } from "react";
import { documentTitle } from "../../config/branding";
import type { ReportReason } from "../../shared/types";
import { Bubble, Button, StatusMark } from "../components";
import {
  ENDED_ACTIONS_I18N,
  ENDED_COPY_I18N,
  type EndReason,
  initialSafetyStatus,
  type RequeueStatus,
  SAFETY_SECTION_COPY_I18N,
  type SafetyActionStatus,
} from "../features/ended/endedView";
import { BlockDialog } from "../features/safety/BlockDialog";
import { ReportDialog } from "../features/safety/ReportDialog";
import { type SafetyAction, safetyStatusText } from "../features/safety/status";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { type Locale, type Localized, useLocale } from "../i18n/locale";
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
  blockStatus?: SafetyActionStatus | undefined;
  /** Report progress for the last partner. Defaults to `initialSafetyStatus(reason).report`. */
  reportStatus?: SafetyActionStatus | undefined;
  /** The user confirmed blocking the last partner (`chat.block`, I-21). */
  onBlock: () => void;
  /** The user submitted a report about the last partner (`chat.report`, I-21). */
  onReport: (reason: ReportReason) => void;
  /** The partner's last message, sent just before they left (FAREWELL-01); shown as plain text. */
  partingWords?: string | null | undefined;
}

export const PARTING_LABEL: Localized<string> = {
  ja: "相手の最後のメッセージ",
  en: "Their last message",
  ko: "상대의 마지막 메시지",
  "zh-Hans": "对方的最后一条消息",
  "zh-Hant": "對方的最後一則訊息",
  es: "Su último mensaje",
  fr: "Son dernier message",
  th: "ข้อความสุดท้ายของคู่สนทนา",
};

const disabledClass = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/**
 * End screen (plan §8.3): the end reason in plain words, "search again" and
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
  partingWords = null,
}: EndedPageProps) {
  const { locale } = useLocale();
  const copy = ENDED_COPY_I18N[locale][reason];
  const actions = ENDED_ACTIONS_I18N[locale];
  const safetyCopy = SAFETY_SECTION_COPY_I18N[locale];
  useDocumentTitle(documentTitle(copy.title));
  const defaults = initialSafetyStatus(reason);
  const block = blockStatus ?? defaults.block;
  const report = reportStatus ?? defaults.report;

  const headingId = useId();
  const cooldownId = useId();
  const partingId = useId();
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
    setRequeueAnnouncement(wasCoolingDown && requeue === "ready" ? actions.ready : "");
  }, [requeue, actions.ready]);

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
      className="flex min-h-dvh flex-col items-center bg-background safe-px pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-center"
    >
      {/* Same layout as the waiting screen: the message in the middle, the actions within thumb reach. */}
      <div className="flex w-full max-w-content flex-1 flex-col items-center justify-center gap-8">
        <StatusMark variant="bubble" />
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
        {partingWords !== null && reason === "partner_left" && (
          <figure
            aria-labelledby={partingId}
            className="flex w-full max-w-80 flex-col gap-2 text-left"
          >
            <figcaption id={partingId} className="text-body text-muted">
              {PARTING_LABEL[locale]}
            </figcaption>
            <Bubble author="partner" text={partingWords} />
          </figure>
        )}
      </div>

      <div className="mt-8 flex w-full max-w-content flex-col items-center gap-6">
        <div className="flex w-full max-w-80 flex-col gap-2">
          <Button
            size="lg"
            block
            aria-disabled={searchDisabled || undefined}
            aria-describedby={requeue === "cooldown" ? cooldownId : undefined}
            className={disabledClass}
            onClick={searchDisabled ? undefined : onSearchAgain}
          >
            {requeue === "joining" ? actions.joining : actions.searchAgain}
          </Button>
          {/* The line keeps its height when empty, so nothing jumps when the cooldown ends. */}
          <p
            id={cooldownId}
            className="min-h-[1lh] text-body text-balance text-muted [word-break:auto-phrase]"
          >
            {requeue === "cooldown" ? actions.cooldown : ""}
          </p>
          <Button variant="ghost" block onClick={onHome}>
            {actions.home}
          </Button>
          <p role="status" className="sr-only">
            {requeueAnnouncement}
          </p>
        </div>

        {/* Quiet on purpose: shown after every chat, so it must not compete with "search again". */}
        <section
          aria-labelledby={safetyHeadingId}
          className="flex w-full flex-col items-center gap-1"
        >
          {/* Neutral on purpose: no question that suggests the partner did something wrong. */}
          <h2
            id={safetyHeadingId}
            ref={safetyHeadingRef}
            tabIndex={-1}
            className={safetyUnavailable ? "text-body text-text" : "sr-only"}
          >
            {safetyUnavailable ? safetyCopy.unavailable : safetyCopy.title}
          </h2>
          {!safetyUnavailable && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <SafetyButton
                status={report}
                label={safetyCopy.report}
                onClick={() => setReportOpen(true)}
              />
              <SafetyButton
                status={block}
                label={safetyCopy.block}
                onClick={() => setBlockOpen(true)}
              />
            </div>
          )}
          {/* Always rendered so progress and results are announced when they change. */}
          <div role="status">
            {statusLine(report, "report", locale)}
            {/* After `chat.ended{blocked}` the title already says so. */}
            {reason !== "blocked" && statusLine(block, "block", locale)}
          </div>
        </section>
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
  onClick,
}: {
  status: SafetyActionStatus;
  label: string;
  onClick: () => void;
}) {
  if (status === "done" || status === "unavailable") return null;
  const busy = status === "sending";
  return (
    <Button
      variant="ghost"
      aria-disabled={busy || undefined}
      className={cx("px-3 whitespace-nowrap underline underline-offset-4", disabledClass)}
      onClick={busy ? undefined : onClick}
    >
      {label}
    </Button>
  );
}

function statusLine(status: SafetyActionStatus, kind: SafetyAction, locale: Locale) {
  const text = safetyStatusText(kind, status, locale);
  if (text === null) return null;
  return (
    <p
      key={kind}
      className={cx("mt-3 text-body", status === "failed" ? "font-bold text-danger" : "text-text")}
    >
      {text}
    </p>
  );
}
