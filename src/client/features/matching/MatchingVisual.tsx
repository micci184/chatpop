import { cx } from "../../lib/cx";
import "./matching.css";

export type MatchingVisualVariant = "searching" | "idle" | "error" | "matched";

export interface MatchingVisualProps {
  variant: MatchingVisualVariant;
  /** Skip the decorative animation (Reduced Motion). */
  reducedMotion: boolean;
}

const bubbleBase = "flex items-center justify-center gap-2 rounded-bubble";

/**
 * Decorative speech-bubble illustration for the matchmaking screen. Hidden from assistive
 * technology: the state is conveyed by the heading, body text and live region.
 */
export function MatchingVisual({ variant, reducedMotion }: MatchingVisualProps) {
  const animation = reducedMotion
    ? "none"
    : variant === "searching"
      ? "bob"
      : variant === "matched"
        ? "pop"
        : "none";

  return (
    <div
      aria-hidden="true"
      data-animation={animation}
      className={cx(
        "flex h-36 items-center justify-center",
        animation === "bob" && "matching-bob",
        animation === "pop" && "matching-pop",
      )}
    >
      {variant === "matched" ? (
        <div className="flex flex-col gap-2">
          <div
            className={cx(bubbleBase, "h-14 w-24 rounded-bl-bubble-tail bg-surface shadow-soft")}
          >
            <Dots className="bg-primary" />
          </div>
          <div
            className={cx(
              bubbleBase,
              "ml-12 h-14 w-24 rounded-br-bubble-tail bg-primary shadow-raised",
            )}
          >
            <Dots className="bg-on-primary" />
          </div>
        </div>
      ) : (
        <div
          className={cx(
            bubbleBase,
            "h-24 w-36 rounded-bl-bubble-tail bg-surface",
            variant === "searching" ? "shadow-raised" : "shadow-soft",
          )}
        >
          {variant === "error" ? (
            <span className="font-display text-display font-extrabold text-primary">!</span>
          ) : (
            <Dots className={variant === "idle" ? "bg-accent" : "bg-primary"} />
          )}
        </div>
      )}
    </div>
  );
}

function Dots({ className }: { className: string }) {
  return (
    <>
      <span className={cx("size-3 rounded-pill", className)} />
      <span className={cx("size-3 rounded-pill", className)} />
      <span className={cx("size-3 rounded-pill", className)} />
    </>
  );
}
