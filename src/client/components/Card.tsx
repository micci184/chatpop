import type { HTMLAttributes } from "react";
import { cx } from "../lib/cx";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Render as a landmark-friendly element when the card is a standalone section. */
  as?: "div" | "section" | "article";
}

export function Card({ as: Tag = "div", className, ...rest }: CardProps) {
  return (
    <Tag
      className={cx("rounded-card bg-surface p-6 text-text shadow-soft", className)}
      {...rest}
    />
  );
}
