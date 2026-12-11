import { useId } from "react";
import { Button, Dialog } from "../../components";
import { BLOCK_COPY } from "./copy";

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
  const points = chatActive
    ? [BLOCK_COPY.endsChat, ...BLOCK_COPY.points, BLOCK_COPY.notRevealedActive]
    : [...BLOCK_COPY.points, BLOCK_COPY.notRevealedEnded];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={BLOCK_COPY.title}
      // A native <dialog> inherits text alignment from where it is mounted (e.g. a centered page).
      className="text-left"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {BLOCK_COPY.cancel}
          </Button>
          <Button aria-describedby={listId} onClick={onConfirm}>
            {BLOCK_COPY.confirm}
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
