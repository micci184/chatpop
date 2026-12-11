import { PROTOCOL_VERSION } from "../../shared/protocol";
import { type Applied, idleRecord, type MatchingState, type Outbound } from "./engine";

/**
 * Expiry (I-12): the queue timeout as a pure transition, and the one deadline the Coordinator's single
 * Durable Object alarm is set to. A Durable Object has exactly one alarm, so every deadline — each live
 * connection's `sessionExpiresAt` and each waiter's `queueExpiresAt` — is multiplexed into it: the alarm
 * is always armed for the earliest of them (`nextDeadline`) and re-armed after every transition and
 * every alarm run. Each run handles everything that is due at that moment, so a late, early or repeated
 * alarm is harmless: whatever is not due yet stays, and whatever was already handled is not due any more.
 *
 * The clock is always passed in (`now`), so tests are deterministic.
 */

/**
 * Queue timeout (protocol §5, §8): every `WAITING` connection whose `queueExpiresAt <= now` returns to
 * `IDLE` and gets `queue.left{expired}`, in queue order; the remaining queue keeps its order. Returns
 * `null` when nothing is due, so callers can skip the commit (and the state object stays the same).
 */
export function expireWaiters<K>(state: MatchingState<K>, now: number): Applied<K> | null {
  const due = state.queue.filter((key) => {
    const record = state.records.get(key);
    return (
      record?.state === "WAITING" && record.queueExpiresAt !== null && record.queueExpiresAt <= now
    );
  });
  if (due.length === 0) return null;

  const records = new Map(state.records);
  const send: Outbound<K>[] = [];
  for (const key of due) {
    const record = records.get(key);
    if (!record) continue;
    records.set(key, idleRecord(record.sessionId));
    send.push({
      to: key,
      event: { v: PROTOCOL_VERSION, type: "queue.left", reason: "expired" },
    });
  }
  const expired = new Set(due);
  return {
    ok: true,
    state: { ...state, records, queue: state.queue.filter((key) => !expired.has(key)) },
    changed: due,
    send,
  };
}

/** The deadlines of one live connection, as its attachment stores them. */
export interface ConnectionDeadlines {
  readonly sessionExpiresAt: number;
  /** Set only while `WAITING`. */
  readonly queueExpiresAt: number | null;
}

/**
 * When the alarm must fire next: the earliest session or queue expiry among `connections`, or `null`
 * when there is nothing to wait for (no live connection). A deadline in the past is returned as is; the
 * alarm then fires at once.
 */
export function nextDeadline(connections: Iterable<ConnectionDeadlines>): number | null {
  let earliest = Number.POSITIVE_INFINITY;
  for (const { sessionExpiresAt, queueExpiresAt } of connections) {
    earliest = Math.min(earliest, sessionExpiresAt, queueExpiresAt ?? Number.POSITIVE_INFINITY);
  }
  return Number.isFinite(earliest) ? earliest : null;
}
