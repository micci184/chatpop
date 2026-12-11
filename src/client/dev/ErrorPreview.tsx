import { useEffect, useState } from "react";
import { Button } from "../components";
import type { AppErrorKind } from "../features/errors/errorView";
import { ErrorPage } from "../pages/ErrorPage";
import { MockPanel, pick } from "./mock";

const ERROR_KINDS: readonly AppErrorKind[] = [
  "session",
  "replaced",
  "outdated",
  "unavailable",
  "busy",
  "too_many_starts",
  "verification",
  "connection",
  "unknown",
];

/**
 * Dev-only preview of the error screen. Open `/?gallery=error&kind=<AppErrorKind>` while running
 * `pnpm dev` (default `connection`); `controls=0` hides the mock panel. `wait=<ms>` keeps the
 * retry disabled for that long, as I-18 will after a `retryAfterMs`.
 */
export function ErrorPreview() {
  const params = new URLSearchParams(window.location.search);
  const [kind, setKind] = useState<AppErrorKind>(() =>
    pick(params.get("kind"), ERROR_KINDS, "connection"),
  );
  const [showControls] = useState(params.get("controls") !== "0");
  const [log, setLog] = useState<string[]>([]);
  const note = (line: string) => setLog((lines) => [line, ...lines].slice(0, 6));
  const [waitMs] = useState(() => Number(params.get("wait")) || 0);
  const [retryAvailable, setRetryAvailable] = useState(waitMs === 0);
  useEffect(() => {
    if (waitMs === 0) return;
    const timer = window.setTimeout(() => setRetryAvailable(true), waitMs);
    return () => window.clearTimeout(timer);
  }, [waitMs]);
  return (
    <>
      <ErrorPage
        key={kind}
        kind={kind}
        retryAvailable={retryAvailable}
        onRetry={(intent) => note(`(retry: ${intent})`)}
        onHome={() => note("(home)")}
      />
      {showControls && (
        <MockPanel log={log}>
          {ERROR_KINDS.map((value) => (
            <Button key={value} variant="secondary" shape="rounded" onClick={() => setKind(value)}>
              {value}
            </Button>
          ))}
        </MockPanel>
      )}
    </>
  );
}
