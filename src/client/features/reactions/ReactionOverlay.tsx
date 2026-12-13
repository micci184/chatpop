import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { cx } from "../../lib/cx";
import { ReactionIcon } from "./icons";
import type { ActiveReaction, ReactionStore } from "./store";
import "./reactions.css";

/**
 * Horizontal lanes in px for received reactions, leftwards from the anchor at the lower right: fixed,
 * no randomness (plan §4). 64 px apart, so the 56 px circles of simultaneous reactions never overlap.
 */
const LANES = [0, -64, -128] as const;

/** Half the circle's width (`size-14`, 56 px), to centre it over a button. */
const HALF_SIZE_PX = 28;

/**
 * The floating reactions over the message list: absolutely positioned, clipped, never hit-testable
 * and hidden from assistive technology, so reading, scrolling, typing and sending are unaffected.
 * Each node leaves on `animationend` or the store's fallback timer, whichever comes first.
 */
export function ReactionOverlay({ store }: { store: ReactionStore }) {
  const { active } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const reduced = useReducedMotion();
  const overlay = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={overlay}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {active.map((item) => (
        <FloatingReaction
          key={item.key}
          item={item}
          overlay={overlay}
          reduced={reduced}
          onEnd={() => store.finish(item.key)}
        />
      ))}
    </div>
  );
}

/**
 * One reaction. An own reaction rises from above the button that sent it (`data-reaction-button`),
 * so it reads as coming from the tap; a received one rises from the lower right, in its lane. Where
 * the button cannot be measured (hidden, or no layout), an own reaction falls back to the lower right.
 */
function FloatingReaction({
  item,
  overlay,
  reduced,
  onEnd,
}: {
  item: ActiveReaction;
  overlay: RefObject<HTMLDivElement | null>;
  reduced: boolean;
  onEnd: () => void;
}) {
  const [left, setLeft] = useState<number | null>(null);

  // Measured before the first paint, so the circle never shows at the fallback spot first.
  useLayoutEffect(() => {
    if (!item.own) return;
    const box = overlay.current?.getBoundingClientRect();
    const button = document
      .querySelector(`[data-reaction-button="${item.reaction}"]`)
      ?.getBoundingClientRect();
    if (!box || !button || button.width === 0 || box.width < HALF_SIZE_PX * 2) return;
    const centre = button.left + button.width / 2 - box.left;
    setLeft(Math.min(Math.max(centre - HALF_SIZE_PX, 0), box.width - HALF_SIZE_PX * 2));
  }, [item.own, item.reaction, overlay]);

  const fromButton = left !== null;
  return (
    <span
      data-reaction={item.reaction}
      data-origin={fromButton ? "button" : "corner"}
      className={cx(
        "absolute bottom-4 grid size-14 place-items-center rounded-pill bg-brand text-on-brand",
        !fromButton && "right-5",
        reduced ? "reaction-fade" : `reaction-float reaction-${item.reaction}`,
      )}
      style={
        {
          left: fromButton ? `${left}px` : undefined,
          "--reaction-x": fromButton ? "0px" : `${LANES[item.slot % LANES.length]}px`,
          "--reaction-ms": `${item.durationMs}ms`,
        } as CSSProperties
      }
      onAnimationEnd={onEnd}
    >
      <ReactionIcon reaction={item.reaction} />
    </span>
  );
}
