import type { ButtonHTMLAttributes, Ref } from "react";
import { cx } from "../lib/cx";

export type ButtonVariant = "primary" | "inverse" | "secondary" | "ghost" | "danger";
export type ButtonSize = "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /**
   * `primary` is the Acid Green CTA with charcoal text; use at most one per screen. `inverse` is the charcoal
   * CTA for a screen whose content is already lime (the Passport tiles), never next to a `primary`.
   */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** `pill` (999px) for CTAs, `rounded` (16px) for compact controls. */
  shape?: "pill" | "rounded";
  block?: boolean;
  /** React 19 passes `ref` as a prop; it reaches the `<button>` (e.g. a dialog's initial focus). */
  ref?: Ref<HTMLButtonElement> | undefined;
}

// Every variant has a 2px border so sizes match; secondary shows it in accent so the button stays
// visible on surface cards and dialogs. Hover states change the fill, not only the shadow.
const variantClass: Record<ButtonVariant, string> = {
  // Acid Green with charcoal text (never white on lime). Unavailable: a solid grey fill, so it reads
  // as "not yet", not as "broken" (both `disabled` and `aria-disabled` are used in the app).
  primary: cx(
    "border-transparent bg-brand text-on-brand hover:brightness-95",
    "disabled:bg-accent disabled:text-muted disabled:opacity-100 disabled:hover:brightness-100",
    "aria-disabled:bg-accent aria-disabled:text-muted aria-disabled:opacity-100",
  ),
  inverse: "border-transparent bg-primary text-on-primary hover:brightness-125",
  secondary: "border-transparent bg-accent text-primary hover:brightness-95",
  ghost: "border-transparent bg-transparent text-primary hover:bg-accent",
  danger: "border-transparent bg-danger text-on-primary hover:brightness-110",
};

const sizeClass: Record<ButtonSize, string> = {
  md: "px-6 text-body",
  lg: "min-h-14 px-8 text-lead",
};

/** The classes of a button, for a link that must look like one (e.g. an external share link). */
export function buttonClass({
  variant = "primary",
  size = "md",
  shape = "pill",
  block = false,
  className,
}: {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  shape?: ButtonProps["shape"] | undefined;
  block?: boolean | undefined;
  className?: string | undefined;
} = {}): string {
  return cx(
    "tap-target inline-flex items-center border-2 justify-center gap-2 font-display font-extrabold",
    "cursor-pointer select-none transition ease-standard duration-fast",
    "motion-safe:active:scale-[0.97]",
    "disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none motion-safe:disabled:active:scale-100",
    shape === "pill" ? "rounded-pill" : "rounded-control",
    variantClass[variant],
    sizeClass[size],
    block && "w-full",
    className,
  );
}

export function Button({
  variant,
  size,
  shape,
  block,
  type = "button",
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, shape, block, className })}
      {...rest}
    />
  );
}
