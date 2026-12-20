import { useSyncExternalStore } from "react";
import { BRANDING } from "../../config/branding";
import { readResolvedTheme, subscribeTheme, themeScheme } from "../features/theme/preference";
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
  // THEME-01: the dark variant on dark themes (same size); everything else keeps the approved logo.
  const theme = useSyncExternalStore(subscribeTheme, readResolvedTheme, readResolvedTheme);
  return (
    <img
      src={themeScheme(theme) === "dark" ? BRANDING.logo.darkSrc : BRANDING.logo.src}
      alt={BRANDING.name}
      width={width}
      height={Math.round((width * BRANDING.logo.height) / BRANDING.logo.width)}
      className={cx("block h-auto max-w-full", className)}
    />
  );
}
