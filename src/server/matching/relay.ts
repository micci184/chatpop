import { PROTOCOL_VERSION } from "../../shared/protocol";
import type { ClientEventOf } from "../../shared/types";
import type { MatchingState, Outbound } from "./engine";

/**
 * Message relay (I-09): decides where one `chat.send` goes, as a pure function over the matching state.
 * It reads the state and never changes it — relaying is not a matching transition, nothing is written
 * to attachments or storage, and the text exists only in the returned events (ADR-002).
 *
 * - **Destination.** The partner is resolved server-side from the pair index (`pairs.get(matchId)`) and
 *   cross-checked against both records; the client's `matchId` only selects which match the sender
 *   means, so a stale or foreign id can never route a message anywhere (protocol §3 "Identifiers").
 * - **Authorization.** Rule 1 of protocol §5: `chat.send` targets the sender's current match while it
 *   is `MATCHED`; anything else is `stale_match` (never `invalid_state`), with the `clientMsgId`.
 * - **Partner going away.** A partner whose connection is no longer available (the DO: socket not OPEN
 *   or already ended, its close event not processed yet) receives nothing. The chat is effectively over —
 *   the pending close event sends `chat.ended{partner_disconnected}` — so the send is answered like a
 *   `chat.send` crossing `chat.ended`: `stale_match`, and the client marks the message unsent.
 * - **Answers.** The partner gets `chat.message` and the sender `chat.ack` (accepted and relayed, not a
 *   delivery receipt), both with the same server `sentAt`. `clientMsgId` is never forwarded.
 * - **Ordering.** The DO handles one frame at a time and sends synchronously, so messages of one pair
 *   reach each side in the order the server accepted them.
 * - **`sentAt` is a display time only.** It is not unique (the workerd clock is coarse and does not
 *   advance during one request, so consecutive messages often share it) and must never be used as an
 *   ordering, identity or deduplication key; the order of arrival is the order.
 *
 * Text validation (code points, line breaks, invisible / bidi / control characters, frame size) happens
 * before this, in the shared `decodeClientEvent`; the text is relayed verbatim, never rewritten.
 */

export type ChatSendEvent = ClientEventOf<"chat.send">;

export interface RelayContext<K> {
  /** Server time of the event; becomes `sentAt`. */
  readonly now: number;
  /** Whether a connection can still receive events right now (the DO: socket OPEN, not ended). */
  readonly isAvailable: (key: K) => boolean;
}

export type RelayResult<K> =
  | { readonly ok: true; readonly send: readonly Outbound<K>[] }
  | { readonly ok: false; readonly code: "stale_match" };

const STALE: RelayResult<never> = { ok: false, code: "stale_match" };

/** Why `resolvePartner` found no destination. */
export type PartnerMiss = "stale_match" | "partner_unavailable";

/**
 * The partner of `from` in `matchId`, resolved server-side from the pair index and cross-checked
 * against both records (shared by `chat.send` and `chat.typing`). `stale_match`: `matchId` is not the
 * sender's current match, or the pair is inconsistent. `partner_unavailable`: the pair is intact but the
 * partner's connection cannot receive events any more (its close event is still pending).
 */
export function resolvePartner<K>(
  state: MatchingState<K>,
  from: K,
  matchId: string,
  isAvailable: (key: K) => boolean,
): { readonly ok: true; readonly to: K } | { readonly ok: false; readonly code: PartnerMiss } {
  const sender = state.records.get(from);
  if (sender?.state !== "MATCHED" || sender.matchId !== matchId) {
    return { ok: false, code: "stale_match" };
  }
  const pair = state.pairs.get(sender.matchId);
  if (!pair || (pair[0] !== from && pair[1] !== from)) return { ok: false, code: "stale_match" };
  const to = pair[0] === from ? pair[1] : pair[0];
  const partner = state.records.get(to);
  if (
    to === from ||
    partner?.state !== "MATCHED" ||
    partner.matchId !== sender.matchId ||
    partner.sessionId !== sender.partnerSessionId ||
    partner.partnerSessionId !== sender.sessionId
  ) {
    return { ok: false, code: "stale_match" };
  }
  if (!isAvailable(to)) return { ok: false, code: "partner_unavailable" };
  return { ok: true, to };
}

/** Route one validated `chat.send` from `from` to its partner, or say why it cannot be relayed. */
export function relay<K>(
  state: MatchingState<K>,
  from: K,
  event: ChatSendEvent,
  ctx: RelayContext<K>,
): RelayResult<K> {
  // A partner going away is answered like a send crossing `chat.ended` (see above).
  const partner = resolvePartner(state, from, event.matchId, ctx.isAvailable);
  if (!partner.ok) return STALE;
  const { to } = partner;

  const { matchId, clientMsgId, text } = event;
  const sentAt = ctx.now;
  return {
    ok: true,
    send: [
      { to, event: { v: PROTOCOL_VERSION, type: "chat.message", matchId, text, sentAt } },
      { to: from, event: { v: PROTOCOL_VERSION, type: "chat.ack", matchId, clientMsgId, sentAt } },
    ],
  };
}

export type ChatReactEvent = ClientEventOf<"chat.react">;

export interface ReactionRelayContext<K> extends RelayContext<K> {
  /** A fresh server-side reaction id (UUID v4); the client's `clientReactionId` is never forwarded. */
  readonly newReactionId: () => string;
}

/**
 * Route one validated `chat.react` (POP Reactions) from `from` to its partner, exactly like a `chat.send`:
 * the destination comes from the pair index, a stale match or a partner going away is `stale_match`, and
 * nothing is stored. The partner gets `chat.reaction` with a server `reactionId`; the sender gets
 * `chat.reacted` with its own `clientReactionId`. Limits are checked by the caller before this.
 */
export function relayReaction<K>(
  state: MatchingState<K>,
  from: K,
  event: ChatReactEvent,
  ctx: ReactionRelayContext<K>,
): RelayResult<K> {
  const partner = resolvePartner(state, from, event.matchId, ctx.isAvailable);
  if (!partner.ok) return STALE;
  const { to } = partner;

  const { matchId, clientReactionId, reaction } = event;
  const sentAt = ctx.now;
  return {
    ok: true,
    send: [
      {
        to,
        event: {
          v: PROTOCOL_VERSION,
          type: "chat.reaction",
          matchId,
          reactionId: ctx.newReactionId(),
          reaction,
          sentAt,
        },
      },
      {
        to: from,
        event: {
          v: PROTOCOL_VERSION,
          type: "chat.reacted",
          matchId,
          clientReactionId,
          reaction,
          sentAt,
        },
      },
    ],
  };
}
