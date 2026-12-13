import { useEffect, useReducer, useRef, useState } from "react";
import { PROTOCOL_VERSION } from "../../shared/protocol";
import { ServerEventSchema } from "../../shared/schemas";
import type { ServerEvent } from "../../shared/types";
import { Button } from "../components";
import {
  initialMatchingState,
  type MatchingAction,
  type MatchingViewState,
  matchingReducer,
} from "../features/matching/matchingState";
import { WaitingPage } from "../pages/WaitingPage";

/**
 * Dev-only preview of the matchmaking screen driven by mock server events (no WebSocket; that is I-18).
 * Open `/?gallery=waiting` while running `pnpm dev`. Query options:
 * - `state=waiting|cancelled|expired|matched|error` picks the starting state,
 * - `controls=0` hides the mock-event panel (for screenshots).
 */
export function WaitingPreview() {
  const params = new URLSearchParams(window.location.search);
  const [state, dispatch] = useReducer(matchingReducer, params.get("state"), initialStateFrom);
  const [showControls] = useState(params.get("controls") !== "0");
  const [log, setLog] = useState<string[]>([]);
  const timers = useRef<number[]>([]);
  useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t);
    },
    [],
  );

  const send = (action: MatchingAction) => {
    // Mock server events go through the shared schema, like real frames will in I-18.
    const event =
      action.type.startsWith("local.") || action.type === "connection.lost"
        ? action
        : ServerEventSchema.parse(action);
    setLog((lines) => [action.type, ...lines].slice(0, 6));
    dispatch(event);
  };
  const later = (event: ServerEvent, ms = 600) => {
    timers.current.push(window.setTimeout(() => send(event), ms));
  };

  return (
    <>
      <WaitingPage
        state={state}
        onCancel={() => {
          send({ type: "local.cancel" });
          later({ v: PROTOCOL_VERSION, type: "queue.left", reason: "cancelled" });
        }}
        onRetry={(intent) => {
          setLog((lines) => [`(retry: ${intent})`, ...lines].slice(0, 6));
          if (intent === "reload") return;
          send({ type: "local.join" });
          later({ v: PROTOCOL_VERSION, type: "queue.waiting", expiresAt: Date.now() + 60_000 });
        }}
        onHome={() => setLog((lines) => ["(home)", ...lines].slice(0, 6))}
        onMatchTransitionEnd={() => setLog((lines) => ["(open chat)", ...lines].slice(0, 6))}
      />
      {showControls && <MockEvents send={send} log={log} />}
    </>
  );
}

function initialStateFrom(name: string | null): MatchingViewState {
  switch (name) {
    case "cancelled":
    case "expired":
      return { status: name };
    case "matched":
      return { status: "matched", matchId: crypto.randomUUID(), cancelRequested: false };
    case "error":
      return { status: "error", kind: "connection" };
    default:
      return initialMatchingState;
  }
}

const v = PROTOCOL_VERSION;
const MOCK_EVENTS: Array<[label: string, action: MatchingAction]> = [
  ["local.join", { type: "local.join" }],
  ["queue.waiting", { v, type: "queue.waiting", expiresAt: 0 }],
  ["left: cancelled", { v, type: "queue.left", reason: "cancelled" }],
  ["left: expired", { v, type: "queue.left", reason: "expired" }],
  [
    "match.found",
    { v, type: "match.found", matchId: "00000000-0000-4000-8000-000000000000", partner: {} },
  ],
  [
    "queue_full",
    {
      v,
      type: "error",
      code: "queue_full",
      fatal: false,
      rejected: "queue.join",
      retryAfterMs: 5000,
    },
  ],
  [
    "closed",
    {
      v,
      type: "error",
      code: "closed",
      fatal: false,
      rejected: "queue.join",
      retryAfterMs: 7_200_000,
    },
  ],
  [
    "rate_limited",
    {
      v,
      type: "error",
      code: "rate_limited",
      fatal: false,
      rejected: "queue.join",
      retryAfterMs: 3000,
    },
  ],
  ["session_expired", { v, type: "error", code: "session_expired", fatal: true }],
  ["session_replaced", { v, type: "error", code: "session_replaced", fatal: true }],
  ["unsupported_version", { v, type: "error", code: "unsupported_version", fatal: true }],
  ["service_unavailable", { v, type: "error", code: "service_unavailable", fatal: true }],
  ["policy_violation", { v, type: "error", code: "policy_violation", fatal: true }],
  [
    "join: internal_error",
    { v, type: "error", code: "internal_error", fatal: false, rejected: "queue.join" },
  ],
  [
    "cancel: invalid_state",
    { v, type: "error", code: "invalid_state", fatal: false, rejected: "queue.cancel" },
  ],
  ["connection lost", { type: "connection.lost" }],
];

function MockEvents({ send, log }: { send: (action: MatchingAction) => void; log: string[] }) {
  return (
    <details className="fixed top-2 right-2 z-10 max-w-80 rounded-card bg-surface p-3 text-text shadow-raised">
      <summary className="cursor-pointer font-display font-extrabold text-primary">
        Mock events (dev)
      </summary>
      <div className="mt-3 flex flex-wrap gap-2">
        {MOCK_EVENTS.map(([label, action]) => (
          <Button key={label} variant="secondary" shape="rounded" onClick={() => send(action)}>
            {label}
          </Button>
        ))}
      </div>
      <ol className="mt-3 text-body text-muted">
        {log.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: append-only dev log
          <li key={i}>{line}</li>
        ))}
      </ol>
    </details>
  );
}
