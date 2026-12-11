import { useState } from "react";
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
  "verification",
  "connection",
  "unknown",
];

/**
 * Dev-only preview of the error screen. Open `/?gallery=error&kind=<AppErrorKind>` while running
 * `pnpm dev` (default `connection`); `controls=0` hides the mock panel.
 */
export function ErrorPreview() {
  const params = new URLSearchParams(window.location.search);
  const [kind, setKind] = useState<AppErrorKind>(() =>
    pick(params.get("kind"), ERROR_KINDS, "connection"),
  );
  const [showControls] = useState(params.get("controls") !== "0");
  const [log, setLog] = useState<string[]>([]);
  const note = (line: string) => setLog((lines) => [line, ...lines].slice(0, 6));
  return (
    <>
      <ErrorPage
        key={kind}
        kind={kind}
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
