import { cx } from "../lib/cx";

export interface BlobProps {
  className?: string;
}

/**
 * Decorative Acid Green shape (docs/design-guidelines.md: at most one or two large blobs per screen,
 * never behind text). Lime on off-white is a fill, not a boundary, so it carries no meaning and is
 * hidden from assistive technology.
 */
export function Blob({ className }: BlobProps) {
  return (
    <svg
      viewBox="0 0 200 200"
      aria-hidden="true"
      focusable="false"
      className={cx("pointer-events-none fill-brand", className)}
    >
      <path d="M152 18c29 17 44 50 40 83-3 27-20 44-41 55-15 8-22 23-36 34-20 15-50 13-71 0C20 177 6 151 8 125c2-22 18-34 34-45 13-9 18-24 27-37C86 19 122 1 152 18Z" />
    </svg>
  );
}
