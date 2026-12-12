import { type CSSProperties, useSyncExternalStore } from "react";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { cx } from "../../lib/cx";
import { ReactionIcon } from "./icons";
import type { ReactionStore } from "./store";
import "./reactions.css";

/**
 * Horizontal lanes in px, leftwards from the anchor at the lower right: fixed, no randomness (plan §4).
 * 64 px apart, so the 56 px circles of simultaneous reactions never overlap.
 */
const LANES = [0, -64, -128] as const;

/**
 * The floating reactions over the message list: absolutely positioned, clipped, never hit-testable
 * and hidden from assistive technology, so reading, scrolling, typing and sending are unaffected.
 * Each node leaves on `animationend` or the store's fallback timer, whichever comes first.
 */
export function ReactionOverlay({ store }: { store: ReactionStore }) {
  const { active } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const reduced = useReducedMotion();
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {active.map((item) => (
        <span
          key={item.key}
          data-reaction={item.reaction}
          className={cx(
            "absolute right-5 bottom-4 grid size-14 place-items-center rounded-pill bg-brand text-on-brand",
            reduced ? "reaction-fade" : `reaction-float reaction-${item.reaction}`,
          )}
          style={
            {
              "--reaction-x": `${LANES[item.slot % LANES.length]}px`,
              "--reaction-ms": `${item.durationMs}ms`,
            } as CSSProperties
          }
          onAnimationEnd={() => store.finish(item.key)}
        >
          <ReactionIcon reaction={item.reaction} />
        </span>
      ))}
    </div>
  );
}
