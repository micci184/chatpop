import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "../lib/cx";

export interface DialogProps {
  open: boolean;
  /** Called on Escape, backdrop click or any close request; the parent sets `open` to false. */
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Buttons rendered at the bottom (e.g. cancel / confirm). */
  actions?: ReactNode;
  className?: string;
}

/**
 * Modal dialog built on the native <dialog> element: `showModal()` provides the focus trap,
 * inert background, Escape handling and top-layer stacking.
 */
export function Dialog({ open, onClose, title, description, children, actions, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the dialog element itself (not its content) is a click on the backdrop.
        if (event.target === event.currentTarget) onClose();
      }}
      className={cx(
        "m-auto w-[calc(100%-2rem)] max-w-content rounded-card bg-surface p-0 text-text shadow-raised",
        "backdrop:bg-scrim",
        className,
      )}
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="font-display text-title font-extrabold text-primary">
          {title}
        </h2>
        {description && (
          <p id={descriptionId} className="text-body text-text">
            {description}
          </p>
        )}
        {children}
        {actions && <div className="flex flex-wrap justify-end gap-3 pt-2">{actions}</div>}
      </div>
    </dialog>
  );
}
