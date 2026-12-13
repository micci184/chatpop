import { PROTOCOL_VERSION } from "../../shared/protocol";
import {
  type Applied,
  earliestChatEnd,
  idleRecord,
  type MatchingState,
  type Outbound,
} from "./engine";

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

/**
 * The earliest `queueExpiresAt` among the waiters `expireWaiters` would look at (queue members whose record
 * is `WAITING`), or `null` if nobody waits. Deliberately read from the same in-memory state as
 * `expireWaiters`: if the alarm deadline came from another source (attachments) and the two ever
 * disagreed, an alarm could fire for a deadline that no run ever clears and re-arm in the past forever.
 */
export function earliestQueueExpiry<K>(state: MatchingState<K>): number | null {
  let earliest = Number.POSITIVE_INFINITY;
  for (const key of state.queue) {
    const record = state.records.get(key);
    if (record?.state === "WAITING" && record.queueExpiresAt !== null) {
      earliest = Math.min(earliest, record.queueExpiresAt);
    }
  }
  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * When the alarm must fire next: the earliest of the live connections' session expiries, the queue
 * deadlines of `state` (`earliestQueueExpiry`) and its chats' ends (`earliestChatEnd`, TIMER-02), or
 * `null` when there is nothing to wait for. Each source
 * is the one its expiry step reads: the DO ends sessions by walking the live attachments and expires
 * waiters from memory. A deadline in the past is returned as is; the alarm then fires at once.
 */
export function nextDeadline<K>(
  sessionExpiries: Iterable<number>,
  state: MatchingState<K>,
): number | null {
  let earliest = Math.min(
    earliestQueueExpiry(state) ?? Number.POSITIVE_INFINITY,
    earliestChatEnd(state) ?? Number.POSITIVE_INFINITY,
  );
  for (const sessionExpiresAt of sessionExpiries) earliest = Math.min(earliest, sessionExpiresAt);
  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * Retry delay when a deadline is still due right after an alarm run handled everything due: that can only
 * be an invariant violation, and re-arming in the past would fire the alarm again at once, forever.
 */
export const OVERDUE_RETRY_MS = 1_000;
