import { cx } from "../../lib/cx";

export interface TwoBubblesProps {
  /** Rendered width in px; height follows the aspect ratio. */
  width?: number;
  className?: string;
}

/**
 * Decorative two-speech-bubble motif for the landing page, drawn from the favicon's bubble
 * (purple bubble, surface-colored dots, accent sparkle as in favicon.svg) plus a mirrored accent bubble for the
 * partner. It is not a character (plan §17: the character is undecided). Colors come only from
 * the brand tokens via `fill-*` utilities. Static by design: no looping animation.
 */
export function TwoBubbles({ width = 160, className }: TwoBubblesProps) {
  return (
    <svg
      viewBox="6 2 152 94"
      width={width}
      height={Math.round((width * 94) / 152)}
      aria-hidden="true"
      focusable="false"
      className={cx("block h-auto max-w-full", className)}
    >
      {/* Partner bubble (accent, tail bottom-right), sitting behind and to the right. */}
      <path
        className="fill-accent"
        d="M84 34h50a14 14 0 0 1 14 14v18a14 14 0 0 1-14 14h-4v14l-16-14H84a14 14 0 0 1-14-14V48a14 14 0 0 1 14-14Z"
      />
      <g className="fill-primary">
        <circle cx="96" cy="57" r="4" />
        <circle cx="109" cy="57" r="4" />
        <circle cx="122" cy="57" r="4" />
      </g>
      {/* Own bubble (primary, tail bottom-left), the favicon's bubble shape. */}
      <path
        className="fill-primary"
        d="M26 18h44a16 16 0 0 1 16 16v14a16 16 0 0 1-16 16H44L26 78V64a16 16 0 0 1-16-16V34a16 16 0 0 1 16-16Z"
      />
      <g className="fill-surface">
        <circle cx="32" cy="41" r="4.5" />
        <circle cx="48" cy="41" r="4.5" />
        <circle cx="64" cy="41" r="4.5" />
      </g>
      {/* Sparkle from the favicon. */}
      <path
        className="fill-accent"
        d="M146 4c1.2 6.4 3.1 8.3 9 9.2-5.9 1.1-7.8 3-9 9.1-.9-6.1-2.8-8-9-9.1 6.2-.8 8.1-2.7 9-9.2Z"
      />
    </svg>
  );
}
