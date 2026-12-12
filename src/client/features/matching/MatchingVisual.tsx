import { cx } from "../../lib/cx";
import "./matching.css";

export type MatchingVisualVariant = "searching" | "idle" | "error" | "matched";

export interface MatchingVisualProps {
  variant: MatchingVisualVariant;
  /** Skip the decorative animation (Reduced Motion). */
  reducedMotion: boolean;
}

/** Circumference of the ring (r = 54): the searching arc covers about a third of it. */
const RING = 2 * Math.PI * 54;

/**
 * Decorative ring and speech bubble for the matchmaking screen (docs/ui-reference.png): a lime arc
 * turns slowly around a charcoal bubble while searching, closes into a full ring on a match, and
 * stays still (grey) when idle or failed. Hidden from assistive technology: the state is conveyed by
 * the heading, body text and live region.
 */
export function MatchingVisual({ variant, reducedMotion }: MatchingVisualProps) {
  const animation = reducedMotion
    ? "none"
    : variant === "searching"
      ? "spin"
      : variant === "matched"
        ? "pop"
        : "none";
  const lime = variant === "searching" || variant === "matched";

  return (
    <div
      aria-hidden="true"
      data-animation={animation}
      className={cx(
        "relative grid size-52 place-items-center",
        animation === "pop" && "matching-pop",
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        className={cx("absolute inset-0 size-full", animation === "spin" && "matching-spin")}
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
      >
        <circle cx="60" cy="60" r="54" className={lime ? "stroke-brand/35" : "stroke-accent"} />
        {lime && (
          <circle
            cx="60"
            cy="60"
            r="54"
            className="stroke-brand"
            strokeDasharray={variant === "matched" ? undefined : `${RING * 0.35} ${RING}`}
            transform="rotate(-90 60 60)"
          />
        )}
      </svg>
      <svg aria-hidden="true" viewBox="4 14 52 48" className="w-20">
        <path
          className={variant === "idle" ? "fill-muted" : "fill-primary"}
          d="M29 19C15 19 7 27 7 37c0 6 3 10 6 13l-3 9 12-6c3 1 5 1 8 1 13 0 23-8 23-18S42 19 29 19Z"
        />
        {variant === "error" ? (
          <path
            className="fill-background"
            d="M27 26h4l-.6 12h-2.8L27 26Zm2 14.5a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Z"
          />
        ) : (
          <g className="fill-background">
            <circle cx="19" cy="36" r="3" />
            <circle cx="29" cy="36" r="3" />
            <circle cx="39" cy="36" r="3" />
          </g>
        )}
      </svg>
    </div>
  );
}
