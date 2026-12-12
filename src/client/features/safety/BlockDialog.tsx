import { useId } from "react";
import { Button, Dialog } from "../../components";
import { useCopy } from "../../i18n/locale";
import { BLOCK_COPY_I18N } from "./copy";

export interface BlockDialogProps {
  open: boolean;
  /** Cancel, Escape or a backdrop click. The parent sets `open` to false. */
  onClose: () => void;
  /**
   * The user confirmed the block. The parent closes the dialog and hands the intent to the
   * connection owner (`chat.block`, wired by I-21); this component sends nothing itself.
   */
  onConfirm: () => void;
  /** The chat is still running, so blocking also ends it (protocol §5). */
  chatActive: boolean;
}

/**
 * Block confirmation (plan §8.3, F-09). Explains that a block only lasts for the anonymous
 * session, can be evaded by the partner (plan §7.2) and is not revealed to them. Used from the chat menu and the end screen.
 */
export function BlockDialog({ open, onClose, onConfirm, chatActive }: BlockDialogProps) {
  const listId = useId();
  const copy = useCopy(BLOCK_COPY_I18N);
  const points = chatActive
    ? [copy.endsChat, ...copy.points, copy.notRevealedActive]
    : [...copy.points, copy.notRevealedEnded];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.title}
      // A native <dialog> inherits text alignment from where it is mounted (e.g. a centered page).
      className="text-left"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button aria-describedby={listId} onClick={onConfirm}>
            {copy.confirm}
          </Button>
        </>
      }
    >
      <ul id={listId} className="flex list-disc flex-col gap-2 pl-6 text-body text-text">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </Dialog>
  );
}
