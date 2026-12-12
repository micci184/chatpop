import { useEffect, useId, useRef, useState } from "react";
import { Button, Dialog } from "../../components";
import { cx } from "../../lib/cx";
import { canStartSafetyAction, type SafetyActionStatus } from "../safety/status";
import { MoreIcon } from "./icons";

export interface ChatHeaderProps {
  /** Confirmed "end chat" (sends `chat.leave`). */
  onLeave: () => void;
  /** Block entry: the chat screen opens the block confirmation (`BlockDialog`). */
  onBlock: () => void;
  /** Report entry: the chat screen opens the report form (`ReportDialog`). */
  onReport: () => void;
  /** Disables the block entry while a block is sending or done (default `available`). */
  blockStatus?: SafetyActionStatus | undefined;
  /** Disables the report entry while a report is sending or done (default `available`). */
  reportStatus?: SafetyActionStatus | undefined;
}

const REPORT_LABEL: Partial<Record<SafetyActionStatus, string>> = {
  sending: "通報を送信中…",
  done: "通報済み",
};
const BLOCK_LABEL: Partial<Record<SafetyActionStatus, string>> = {
  sending: "ブロック中…",
  done: "ブロック済み",
};

const disabledItemClass =
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";

const itemClass = cx(
  "tap-target flex w-full items-center rounded-control px-4 text-left text-body font-bold",
  "cursor-pointer transition-colors ease-standard duration-fast hover:bg-accent",
);

/**
 * Top bar: the anonymous partner and the end menu. The menu is a disclosure (button +
 * list of buttons) rather than an ARIA `menu`, so Tab / Enter / Escape work without extra roles.
 */
export function ChatHeader({
  onLeave,
  onBlock,
  onReport,
  blockStatus = "available",
  reportStatus = "available",
}: ChatHeaderProps) {
  const canBlock = canStartSafetyAction(blockStatus);
  const canReport = canStartSafetyAction(reportStatus);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector("button")?.focus();
    const outside = (target: EventTarget | null) =>
      target instanceof Node &&
      !menuRef.current?.contains(target) &&
      !triggerRef.current?.contains(target);
    const onPointerDown = (event: PointerEvent) => {
      if (outside(event.target)) setMenuOpen(false);
    };
    // Tabbing out of the open menu closes it, so it never covers the conversation unattended.
    const onFocusIn = (event: FocusEvent) => {
      if (outside(event.target)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const choose = (action: () => void) => {
    // Hand focus back to the trigger before the entry is hidden: a dialog opened next returns
    // focus to it on close, instead of to a hidden menu entry (which would drop focus to <body>).
    triggerRef.current?.focus();
    setMenuOpen(false);
    action();
  };

  return (
    <header className="relative z-10 flex items-center gap-3 bg-surface px-5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
      <h1 className="sr-only">匿名の相手</h1>
      {/* Connection state: this screen is shown only while the chat is live (it ends otherwise). */}
      <p className="flex items-center gap-2 text-body font-bold text-text">
        <span
          aria-hidden="true"
          className="size-2.5 rounded-pill bg-brand ring-2 ring-primary/15"
        />
        チャット中
      </p>
      <span className="flex-1" />

      <button
        ref={triggerRef}
        type="button"
        aria-label="メニュー"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={() => setMenuOpen((open) => !open)}
        className={cx(
          "tap-target grid place-items-center rounded-pill text-primary",
          "cursor-pointer transition-colors ease-standard duration-fast hover:bg-accent",
          menuOpen && "bg-accent",
        )}
      >
        <MoreIcon className="size-6" />
      </button>

      <div
        ref={menuRef}
        id={menuId}
        hidden={!menuOpen}
        className="absolute top-full right-4 mt-2 w-60 rounded-card bg-surface p-2 shadow-raised"
      >
        <ul className="flex flex-col gap-1">
          <li>
            <button
              type="button"
              className={cx(itemClass, "text-text")}
              onClick={() => choose(() => setConfirmLeave(true))}
            >
              会話を終了する
            </button>
          </li>
          {/* Block / report act on the partner: set apart from leaving, same look as each other. */}
          <li aria-hidden="true" className="mx-4 my-1 border-t border-accent" />
          <li>
            <button
              type="button"
              aria-disabled={!canBlock || undefined}
              className={cx(itemClass, "text-text", disabledItemClass)}
              onClick={canBlock ? () => choose(onBlock) : undefined}
            >
              {BLOCK_LABEL[blockStatus] ?? "この相手をブロック"}
            </button>
          </li>
          <li>
            <button
              type="button"
              aria-disabled={!canReport || undefined}
              className={cx(itemClass, "text-text", disabledItemClass)}
              onClick={canReport ? () => choose(onReport) : undefined}
            >
              {REPORT_LABEL[reportStatus] ?? "通報する"}
            </button>
          </li>
        </ul>
      </div>

      <Dialog
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title="会話を終了しますか？"
        description="終了すると、この会話には戻れません。"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmLeave(false)}>
              キャンセル
            </Button>
            <Button
              onClick={() => {
                setConfirmLeave(false);
                onLeave();
              }}
            >
              終了する
            </Button>
          </>
        }
      />
    </header>
  );
}
