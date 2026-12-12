import { useEffect, useRef, useState } from "react";
import type { ClientEvent, MatchId } from "../../../shared/types";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { receivedReactionsShown, setReceivedReactionsShown } from "./preference";
import { createReactionStore, type ReactionStore } from "./store";

/**
 * The reaction store of one match (mount with the chat screen, `key={matchId}`). Returning the store
 * itself, not its state, keeps the chat screen from re-rendering on every reaction: only the bar and
 * the overlay subscribe. Everything is stopped when the screen unmounts.
 */
export function useReactions(matchId: MatchId, send: (event: ClientEvent) => void): ReactionStore {
  const sendRef = useRef(send);
  sendRef.current = send;
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const [store] = useState(() =>
    createReactionStore({
      matchId,
      send: (event) => sendRef.current(event),
      reducedMotion: () => reducedRef.current,
      showReceived: receivedReactionsShown(),
      onShowReceivedChange: setReceivedReactionsShown,
    }),
  );
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  return store;
}
