import { BRANDING } from "../../config/branding";
import { cx } from "../lib/cx";

export interface LogoProps {
  /** Rendered width in px; height follows the SVG's aspect ratio. */
  width?: number;
  className?: string;
}

/**
 * The brand wordmark (`BRANDING.logo`; by default the approved chatpop logo, public/assets/logo.svg).
 * Do not restyle or replace it without review.
 */
export function Logo({ width = 240, className }: LogoProps) {
  return (
    <img
      src={BRANDING.logo.src}
      alt={BRANDING.name}
      width={width}
      height={Math.round((width * BRANDING.logo.height) / BRANDING.logo.width)}
      className={cx("block h-auto max-w-full", className)}
    />
  );
}
