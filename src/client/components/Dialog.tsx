import { type ReactNode, type RefObject, useEffect, useId, useRef } from "react";
import { cx } from "../lib/cx";

export interface DialogProps {
  open: boolean;
  /**
   * Called whenever the dialog asks to close or has closed on its own: Escape, a backdrop click,
   * or a native close (e.g. the browser's close watcher). The parent should set `open` to false.
   */
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Buttons rendered at the bottom (e.g. cancel / confirm). */
  actions?: ReactNode;
  /**
   * Where focus starts when the dialog opens (default: the browser's choice, its first focusable element).
   * Used to start on the safe choice when it is not the first one.
   */
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
}

/**
 * Modal dialog built on the native <dialog> element: `showModal()` provides the focus trap,
 * inert background, Escape handling, top-layer stacking and returning focus to the opener.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  actions,
  initialFocus,
  className,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdrop = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      initialFocus?.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, initialFocus]);

  return (
    // The backdrop click is a pointer-only shortcut; keyboard users close with Escape (`cancel`).
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape is the keyboard equivalent, handled natively.
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        // Let the parent decide; it closes the dialog by setting `open` to false.
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        // Browsers return focus to the opener themselves; do it explicitly for consistency.
        if (opener.current?.isConnected) opener.current.focus();
        opener.current = null;
        // The dialog closed without the parent asking (close watcher, form[method=dialog]):
        // report it so `open` cannot get stuck at true.
        if (open) onClose();
      }}
      onPointerDown={(event) => {
        pointerDownOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // A click whose press and release both hit the dialog element itself (not its content)
        // is a backdrop click. A drag that starts inside the content does not close the dialog.
        const onBackdrop = event.target === event.currentTarget && pointerDownOnBackdrop.current;
        pointerDownOnBackdrop.current = false;
        if (onBackdrop) onClose();
      }}
      className={cx(
        "m-auto w-[calc(100%-2rem)] max-w-content rounded-card bg-surface p-0 text-text shadow-raised",
        // Tall dialogs (the report form on a 320px phone) scroll inside. With the soft keyboard up
        // this only fits where `dvh` shrinks for it (`interactive-widget=resizes-content`, Chrome for
        // Android); on iOS Safari the lower part may sit under the keyboard but still scrolls.
        "max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain",
        "backdrop:bg-scrim",
        className,
      )}
    >
      <div className="flex flex-col gap-4 p-6">
        <h2
          id={titleId}
          className="font-display text-title font-extrabold text-balance text-primary [word-break:auto-phrase]"
        >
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
