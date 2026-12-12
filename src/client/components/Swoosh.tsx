import { cx } from "../lib/cx";

export interface SwooshProps {
  className?: string;
}

/**
 * Decorative Acid Green paint stroke (docs/ui-reference.png): one broad curve that flows in from the
 * screen edge through open space, never behind text. Lime on off-white is a fill, not a boundary, so it
 * carries no meaning and is hidden from assistive technology. Stretches to the box it is given.
 */
export function Swoosh({ className }: SwooshProps) {
  return (
    <svg
      viewBox="0 0 400 300"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className={cx("pointer-events-none stroke-brand", className)}
      fill="none"
      strokeWidth="64"
      strokeLinecap="round"
    >
      <path d="M430 40C340 30 300 90 250 140S130 190 90 230-10 290-40 300" />
    </svg>
  );
}
