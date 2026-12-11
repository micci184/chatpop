import { PROTOCOL_VERSION } from "../../shared/protocol";
import type { ClientEventOf, ServerEventOf } from "../../shared/types";
import type { MatchingState } from "./engine";
import { resolvePartner } from "./relay";

/**
 * Typing indicator relay (I-11): decides whether one `chat.typing` reaches the sender's partner, as a
 * pure function over the matching state. Like `relay`, it changes no matching state and nothing is
 * written to attachments or storage; the typing state exists only in the returned event and on the
 * receiver, which expires `typing: true` after `LIMITS.typingTtlMs` (protocol §8).
 *
 * - **Destination.** The partner is resolved server-side from the pair index (`resolvePartner`); the
 *   client's `matchId` only selects which match it means.
 * - **Authorization.** Protocol §5 rule 1, exactly like `chat.send`: anything but the sender's current
 *   match while `MATCHED` is `stale_match` — including a typing event crossing `chat.ended`, so nothing
 *   is delivered after a chat ends.
 * - **Partner going away.** A partner whose connection is no longer available receives nothing and the
 *   event is dropped silently: typing is ephemeral, and `chat.ended{partner_disconnected}` follows when
 *   the pending close is processed.
 * - **Throttle** (protocol §5): at most one forwarded `chat.typing` per connection and match per
 *   `minIntervalMs`; excess is dropped silently, never answered. Only forwarded events count, so a
 *   dropped burst cannot extend the window. The caller keeps `forwarded` (in memory only) and passes it
 *   back as `last`.
 */

export type ChatTypingEvent = ClientEventOf<"chat.typing">;

/** The last `chat.typing` forwarded for one connection. */
export interface TypingForwarded {
  readonly matchId: string;
  readonly at: number;
}

export interface TypingContext<K> {
  /** Server time of the event. */
  readonly now: number;
  /** Whether a connection can still receive events right now (the DO: socket OPEN, not ended). */
  readonly isAvailable: (key: K) => boolean;
  /** Minimum time between two forwarded events of one connection and match. */
  readonly minIntervalMs: number;
  /** What was last forwarded for the sender, if anything. */
  readonly last: TypingForwarded | undefined;
}

export type TypingResult<K> =
  | {
      readonly kind: "forward";
      readonly to: K;
      readonly event: ServerEventOf<"chat.typing">;
      readonly forwarded: TypingForwarded;
    }
  | { readonly kind: "drop"; readonly reason: "partner_unavailable" | "throttled" }
  | { readonly kind: "stale_match" };

/**
 * Whether a typing event for `matchId` at `now` comes too soon after `last`. A previous match never
 * throttles a new one; a clock that went backwards counts as too soon (fail closed).
 */
export function isTypingThrottled(
  last: TypingForwarded | undefined,
  matchId: string,
  now: number,
  minIntervalMs: number,
): boolean {
  return last !== undefined && last.matchId === matchId && now - last.at < minIntervalMs;
}

/** Route one validated `chat.typing` from `from` to its partner, drop it, or reject it. */
export function relayTyping<K>(
  state: MatchingState<K>,
  from: K,
  event: ChatTypingEvent,
  ctx: TypingContext<K>,
): TypingResult<K> {
  const partner = resolvePartner(state, from, event.matchId, ctx.isAvailable);
  if (!partner.ok) {
    return partner.code === "stale_match"
      ? { kind: "stale_match" }
      : { kind: "drop", reason: "partner_unavailable" };
  }
  if (isTypingThrottled(ctx.last, event.matchId, ctx.now, ctx.minIntervalMs)) {
    return { kind: "drop", reason: "throttled" };
  }
  const { matchId, typing } = event;
  return {
    kind: "forward",
    to: partner.to,
    event: { v: PROTOCOL_VERSION, type: "chat.typing", matchId, typing },
    forwarded: { matchId, at: ctx.now },
  };
}
