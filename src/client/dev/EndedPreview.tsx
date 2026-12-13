import { useEffect, useRef, useState } from "react";
import { LIMITS } from "../../config/limits";
import { ChatEndedReasonSchema } from "../../shared/schemas";
import { Button } from "../components";
import {
  type EndReason,
  initialSafetyStatus,
  type RequeueStatus,
  requeueReadyAt,
  type SafetyActionStatus,
} from "../features/ended/endedView";
import { EndedPage } from "../pages/EndedPage";
import { MockPanel, pick } from "./mock";

const END_REASONS: readonly EndReason[] = [...ChatEndedReasonSchema.options, "connection_lost"];
const REQUEUE: readonly RequeueStatus[] = ["ready", "cooldown", "joining"];

/**
 * Dev-only preview of the end screen with mock acks (no network; I-18 / I-21 wire the real ones).
 * Open `/?gallery=ended` while running `pnpm dev`. Query options:
 * - `reason=left|partner_left|partner_disconnected|blocked|expired|connection_lost` (default `partner_left`),
 * - `requeue=ready|cooldown|joining` pins "search again"; by default it cools down for
 *   `LIMITS.requeueCooldownMs` after load, like I-18 will do from the end time,
 * - `controls=0` hides the mock panel (for screenshots).
 */
export function EndedPreview() {
  const params = new URLSearchParams(window.location.search);
  const [reason, setReason] = useState<EndReason>(() =>
    pick(params.get("reason"), END_REASONS, "partner_left"),
  );
  const pinned = pick(params.get("requeue"), REQUEUE, null);
  const [requeue, setRequeue] = useState<RequeueStatus>(pinned ?? "cooldown");
  const [block, setBlock] = useState<SafetyActionStatus>(initialSafetyStatus(reason).block);
  const [report, setReport] = useState<SafetyActionStatus>(initialSafetyStatus(reason).report);
  const [showControls] = useState(params.get("controls") !== "0");
  const [log, setLog] = useState<string[]>([]);
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, ms = 700) => timers.current.push(window.setTimeout(fn, ms));
  const note = (line: string) => setLog((lines) => [line, ...lines].slice(0, 6));

  useEffect(() => {
    const pending = timers.current;
    if (pinned === null) {
      const endedAt = Date.now();
      pending.push(window.setTimeout(() => setRequeue("ready"), requeueReadyAt(endedAt) - endedAt));
    }
    return () => {
      for (const t of pending) window.clearTimeout(t);
    };
  }, [pinned]);

  const restart = (next: EndReason) => {
    setReason(next);
    setBlock(initialSafetyStatus(next).block);
    setReport(initialSafetyStatus(next).report);
    setRequeue("cooldown");
    later(() => setRequeue("ready"), LIMITS.requeueCooldownMs);
  };

  return (
    // `key` remounts the page per reason, as a new end screen would be.
    <>
      <EndedPage
        key={reason}
        reason={reason}
        requeue={requeue}
        blockStatus={block}
        reportStatus={report}
        onSearchAgain={() => {
          note("queue.join");
          setRequeue("joining");
        }}
        onHome={() => note("(home)")}
        onBlock={() => {
          note("chat.block");
          setBlock("sending");
          later(() => setBlock("done"));
        }}
        onReport={(value) => {
          note(`chat.report: ${value}`);
          setReport("sending");
          later(() => setReport(value === "other" ? "failed" : "done"));
        }}
      />
      {showControls && (
        <MockPanel log={log}>
          {END_REASONS.map((value) => (
            <Button key={value} variant="secondary" shape="rounded" onClick={() => restart(value)}>
              {value}
            </Button>
          ))}
        </MockPanel>
      )}
    </>
  );
}
