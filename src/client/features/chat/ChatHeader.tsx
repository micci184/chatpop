import { useEffect, useId, useRef, useState } from "react";
import type { Profile } from "../../../shared/schemas";
import { Button, Dialog } from "../../components";
import { type Localized, useCopy, useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { profileSummary } from "../profile/labels";
import { canStartSafetyAction, type SafetyActionStatus } from "../safety/status";
import { MoreIcon } from "./icons";

export interface ChatHeaderProps {
  /** What the partner chose to share in `match.found` (default: nothing). Rendered as plain text. */
  partner?: Profile | undefined;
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

const HEADER_COPY: Localized<{
  anonymous: string;
  live: string;
  menu: string;
  leave: string;
  block: string;
  report: string;
  reportStatus: Partial<Record<SafetyActionStatus, string>>;
  blockStatus: Partial<Record<SafetyActionStatus, string>>;
  confirmTitle: string;
  confirmBody: string;
  cancel: string;
  confirm: string;
}> = {
  ja: {
    anonymous: "匿名の相手",
    live: "チャット中",
    menu: "メニュー",
    leave: "会話を終了する",
    block: "この相手をブロック",
    report: "通報する",
    reportStatus: { sending: "通報を送信中…", done: "通報済み" },
    blockStatus: { sending: "ブロック中…", done: "ブロック済み" },
    confirmTitle: "会話を終了しますか？",
    confirmBody: "終了すると、この会話には戻れません。",
    cancel: "キャンセル",
    confirm: "終了する",
  },
  en: {
    anonymous: "Anonymous",
    live: "Chatting",
    menu: "Menu",
    leave: "End chat",
    block: "Block this person",
    report: "Report",
    reportStatus: { sending: "Sending report…", done: "Reported" },
    blockStatus: { sending: "Blocking…", done: "Blocked" },
    confirmTitle: "End this chat?",
    confirmBody: "You can't come back to this chat once it ends.",
    cancel: "Cancel",
    confirm: "End",
  },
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
  partner = {},
  onLeave,
  onBlock,
  onReport,
  blockStatus = "available",
  reportStatus = "available",
}: ChatHeaderProps) {
  const copy = useCopy(HEADER_COPY);
  const { locale } = useLocale();
  const summary = profileSummary(partner, locale);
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
      <div className="flex min-w-0 flex-1 flex-col">
        {/* The partner's nickname (plain text) or "anonymous". */}
        <h1 className="truncate text-lead font-bold text-text">
          {partner.nickname ?? copy.anonymous}
        </h1>
        {/* Connection state (this screen exists only while the chat is live) and what they shared. */}
        <p className="flex min-w-0 items-center gap-2 text-body text-muted">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-pill bg-brand ring-2 ring-primary/15"
          />
          <span className="truncate">
            {copy.live}
            {summary && ` · ${summary}`}
          </span>
        </p>
      </div>

      <button
        ref={triggerRef}
        type="button"
        aria-label={copy.menu}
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
              {copy.leave}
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
              {copy.blockStatus[blockStatus] ?? copy.block}
            </button>
          </li>
          <li>
            <button
              type="button"
              aria-disabled={!canReport || undefined}
              className={cx(itemClass, "text-text", disabledItemClass)}
              onClick={canReport ? () => choose(onReport) : undefined}
            >
              {copy.reportStatus[reportStatus] ?? copy.report}
            </button>
          </li>
        </ul>
      </div>

      <Dialog
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title={copy.confirmTitle}
        description={copy.confirmBody}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmLeave(false)}>
              {copy.cancel}
            </Button>
            <Button
              onClick={() => {
                setConfirmLeave(false);
                onLeave();
              }}
            >
              {copy.confirm}
            </Button>
          </>
        }
      />
    </header>
  );
}
