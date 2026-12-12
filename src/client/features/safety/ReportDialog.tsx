import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { ReportReason } from "../../../shared/types";
import { Button, Dialog } from "../../components";
import { useCopy } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { REPORT_COPY_I18N, REPORT_REASON_LABELS_I18N, REPORT_REASONS } from "./copy";

export interface ReportDialogProps {
  open: boolean;
  /** Cancel, Escape or a backdrop click. The parent sets `open` to false. */
  onClose: () => void;
  /**
   * The user submitted a report with a reason from the protocol's `ReportReason` enum. The parent
   * closes the dialog and hands the intent to the connection owner (`chat.report`, wired by I-21);
   * this component sends nothing itself.
   */
  onSubmit: (reason: ReportReason) => void;
}

/**
 * Report form (plan §8.3, F-10): one required reason and a plain statement of what is sent.
 * Used from the chat menu and the end screen. The choice resets every time the dialog opens.
 */
export function ReportDialog({ open, onClose, onSubmit }: ReportDialogProps) {
  const copy = useCopy(REPORT_COPY_I18N);
  const reasonLabels = useCopy(REPORT_REASON_LABELS_I18N);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [showError, setShowError] = useState(false);
  const formId = useId();
  const errorId = useId();
  const disclosureId = useId();
  const groupRef = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    if (!open) return;
    setReason(null);
    setShowError(false);
  }, [open]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason === null) {
      setShowError(true);
      groupRef.current?.querySelector("input")?.focus();
      return;
    }
    onSubmit(reason);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.title}
      // A native <dialog> inherits text alignment from where it is mounted (e.g. a centered page).
      className="text-left"
      description={copy.description}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button type="submit" form={formId} aria-describedby={disclosureId}>
            {copy.submit}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-4">
        <fieldset
          ref={groupRef}
          aria-describedby={showError ? errorId : undefined}
          aria-invalid={showError || undefined}
          className="flex flex-col gap-2"
        >
          <legend className="mb-2 font-bold text-text">{copy.legend}</legend>
          {REPORT_REASONS.map((value) => (
            <label
              key={value}
              className={cx(
                "tap-target flex cursor-pointer items-center gap-3 rounded-control border-2 px-4 py-2 text-body text-text",
                "transition-colors ease-standard duration-fast hover:bg-accent",
                reason === value ? "border-primary bg-accent font-bold" : "border-accent",
              )}
            >
              <input
                type="radio"
                name={`${formId}-reason`}
                value={value}
                checked={reason === value}
                onChange={() => {
                  setReason(value);
                  setShowError(false);
                }}
                className="size-5 shrink-0 accent-primary"
              />
              {reasonLabels[value]}
            </label>
          ))}
        </fieldset>
        {showError && (
          <p id={errorId} role="alert" className="font-bold text-danger">
            {copy.required}
          </p>
        )}
        <section
          id={disclosureId}
          aria-label={copy.disclosureTitle}
          className="flex flex-col gap-1 rounded-control border-2 border-accent px-4 py-3"
        >
          <h3 className="font-bold text-text">{copy.disclosureTitle}</h3>
          {copy.disclosure.map((line) => (
            <p key={line} className="text-body text-text">
              {line}
            </p>
          ))}
        </section>
      </form>
    </Dialog>
  );
}
