import { cx } from "../lib/cx";

export interface LogoProps {
  /** Rendered width in px; height follows the SVG's aspect ratio. */
  width?: number;
  className?: string;
}

/** The approved chatpop wordmark (public/assets/logo.svg). Do not restyle or replace without review. */
export function Logo({ width = 240, className }: LogoProps) {
  return (
    <img
      src="/assets/logo.svg"
      alt="chatpop"
      width={width}
      height={Math.round((width * 105) / 382)}
      className={cx("block h-auto max-w-full", className)}
    />
  );
}
