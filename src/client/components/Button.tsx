import type { ButtonHTMLAttributes } from "react";
import { cx } from "../lib/cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary` is the purple/white CTA; use at most one per screen. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** `pill` (999px) for CTAs, `rounded` (16px) for compact controls. */
  shape?: "pill" | "rounded";
  block?: boolean;
}

const variantClass: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary shadow-soft hover:shadow-raised",
  secondary: "bg-surface text-primary shadow-soft hover:bg-accent",
  ghost: "bg-transparent text-primary hover:bg-surface",
  danger: "bg-danger text-on-primary shadow-soft hover:shadow-raised",
};

const sizeClass: Record<ButtonSize, string> = {
  md: "min-h-11 px-6 text-body",
  lg: "min-h-14 px-8 text-lead",
};

export function Button({
  variant = "primary",
  size = "md",
  shape = "pill",
  block = false,
  type = "button",
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "tap-target inline-flex items-center justify-center gap-2 font-display font-extrabold",
        "cursor-pointer select-none transition ease-standard duration-fast",
        "motion-safe:active:scale-[0.97]",
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none motion-safe:disabled:active:scale-100",
        shape === "pill" ? "rounded-pill" : "rounded-control",
        variantClass[variant],
        sizeClass[size],
        block && "w-full",
        className,
      )}
      {...rest}
    />
  );
}
