import {
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
  useId,
} from "react";
import { cx } from "../lib/cx";

interface FieldOwnProps {
  /** Visible label. Required: placeholders are not labels. */
  label: string;
  hint?: string | undefined;
  /** Error message; marks the control invalid and is announced with it. */
  error?: string | undefined;
  /** Visually hide the label while keeping it as the accessible name. */
  hideLabel?: boolean | undefined;
}

const controlClass = cx(
  "w-full rounded-control border-2 border-border bg-surface px-4 py-3 text-body text-text",
  "placeholder:text-muted transition-colors ease-standard duration-fast",
  "focus-visible:border-primary focus-visible:outline-offset-0",
  "aria-invalid:border-danger",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

function FieldShell({
  id,
  label,
  hint,
  error,
  hideLabel,
  hintId,
  errorId,
  children,
}: FieldOwnProps & { id: string; hintId: string; errorId: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={cx("font-bold text-text", hideLabel && "sr-only")}>
        {label}
      </label>
      {children}
      {hint && (
        <p id={hintId} className="text-body text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="font-bold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function useFieldIds(hint?: string, error?: string) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;
  return { id, hintId, errorId, describedBy };
}

export type InputProps = FieldOwnProps & Omit<InputHTMLAttributes<HTMLInputElement>, "id">;

export function Input({ label, hint, error, hideLabel, className, ...rest }: InputProps) {
  const { id, hintId, errorId, describedBy } = useFieldIds(hint, error);
  return (
    <FieldShell {...{ id, label, hint, error, hideLabel, hintId, errorId }}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(controlClass, "min-h-(--tap-target)", className)}
        {...rest}
      />
    </FieldShell>
  );
}

export type TextAreaProps = FieldOwnProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id">;

export function TextArea({
  label,
  hint,
  error,
  hideLabel,
  className,
  rows = 3,
  ...rest
}: TextAreaProps) {
  const { id, hintId, errorId, describedBy } = useFieldIds(hint, error);
  return (
    <FieldShell {...{ id, label, hint, error, hideLabel, hintId, errorId }}>
      <textarea
        id={id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(controlClass, "min-h-(--tap-target) resize-y", className)}
        {...rest}
      />
    </FieldShell>
  );
}
