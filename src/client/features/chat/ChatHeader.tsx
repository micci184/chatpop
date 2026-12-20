import { Shuffle } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { Profile } from "../../../shared/schemas";
import { Button, Dialog } from "../../components";
import { type Locale, type Localized, useCopy, useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { Flag } from "../profile/Flag";
import { ageGroupLabel, placeName } from "../profile/labels";
import { useSubdivisionNames } from "../profile/subdivisions";
import { REACTION_COPY } from "../reactions/copy";
import type { ReactionStore } from "../reactions/store";
import { canStartSafetyAction, type SafetyActionStatus } from "../safety/status";
import { THEME_COPY } from "../theme/copy";
import { ThemeDialog } from "../theme/ThemeSettings";
import { TRANSLATION_COPY } from "../translation/copy";
import { setTranslationSettings } from "../translation/settings";
import { useTranslationSettings } from "../translation/TranslationSettings";
import { FAREWELL_COPY } from "./farewell";
import { MoreIcon } from "./icons";

export interface ChatHeaderProps {
  /** What the partner chose to share in `match.found` (default: nothing). Rendered as plain text. */
  partner?: Profile | undefined;
  /**
   * Confirmed "end chat": `farewell` is the canned goodbye to send first (FAREWELL-01), or `null` to leave
   * without a message. The caller sends `chat.leave` either way.
   */
  onLeave: (farewell: string | null) => void;
  /** "Next" (UI-08): leave and search again at once, no confirmation. */
  onNext: () => void;
  /** Disables Next, e.g. after "end chat" was confirmed and its `chat.leave` is on its way. */
  nextDisabled?: boolean | undefined;
  /** Block entry: the chat screen opens the block confirmation (`BlockDialog`). */
  onBlock: () => void;
  /** Report entry: the chat screen opens the report form (`ReportDialog`). */
  onReport: () => void;
  /** Disables the block entry while a block is sending or done (default `available`). */
  blockStatus?: SafetyActionStatus | undefined;
  /** Disables the report entry while a report is sending or done (default `available`). */
  reportStatus?: SafetyActionStatus | undefined;
  /** POP Reactions of this match: adds the "show partner's reactions" switch to the menu (#84). */
  reactions?: ReactionStore | undefined;
}

export const HEADER_COPY: Localized<{
  anonymous: string;
  next: string;
  /** Next's accessible name; starts with the visible `next` (WCAG 2.5.3 Label in Name). */
  nextLabel: string;
  menu: string;
  leave: string;
  block: string;
  report: string;
  reportStatus: Partial<Record<SafetyActionStatus, string>>;
  blockStatus: Partial<Record<SafetyActionStatus, string>>;
  confirmTitle: string;
  confirmBody: string;
}> = {
  ja: {
    anonymous: "匿名の相手",
    next: "次の相手",
    nextLabel: "次の相手をさがす",
    menu: "メニュー",
    leave: "会話を終了する",
    block: "この相手をブロック",
    report: "通報する",
    reportStatus: { sending: "通報を送信中…", done: "通報済み" },
    blockStatus: { sending: "ブロック中…", done: "ブロック済み" },
    confirmTitle: "会話を終了しますか？",
    confirmBody: "終了すると、この会話には戻れません。",
  },
  en: {
    anonymous: "Anonymous",
    next: "Next",
    nextLabel: "Next: find a new partner",
    menu: "Menu",
    leave: "End chat",
    block: "Block this person",
    report: "Report",
    reportStatus: { sending: "Sending report…", done: "Reported" },
    blockStatus: { sending: "Blocking…", done: "Blocked" },
    confirmTitle: "End this chat?",
    confirmBody: "You can't come back to this chat once it ends.",
  },
  ko: {
    anonymous: "익명의 상대",
    next: "다음 상대",
    nextLabel: "다음 상대 찾기",
    menu: "메뉴",
    leave: "대화 종료",
    block: "이 상대 차단",
    report: "신고하기",
    reportStatus: { sending: "신고 보내는 중…", done: "신고 완료" },
    blockStatus: { sending: "차단 중…", done: "차단 완료" },
    confirmTitle: "대화를 종료할까요?",
    confirmBody: "종료하면 이 대화로 돌아올 수 없습니다.",
  },
  "zh-Hans": {
    anonymous: "匿名对象",
    next: "下一位",
    nextLabel: "下一位：寻找新的聊天对象",
    menu: "菜单",
    leave: "结束聊天",
    block: "屏蔽此人",
    report: "举报",
    reportStatus: { sending: "正在提交举报…", done: "已举报" },
    blockStatus: { sending: "正在屏蔽…", done: "已屏蔽" },
    confirmTitle: "要结束聊天吗？",
    confirmBody: "结束后将无法回到这段聊天。",
  },
  "zh-Hant": {
    anonymous: "匿名對象",
    next: "下一位",
    nextLabel: "下一位：尋找新的聊天對象",
    menu: "選單",
    leave: "結束聊天",
    block: "封鎖此人",
    report: "檢舉",
    reportStatus: { sending: "正在送出檢舉…", done: "已檢舉" },
    blockStatus: { sending: "正在封鎖…", done: "已封鎖" },
    confirmTitle: "要結束聊天嗎？",
    confirmBody: "結束後將無法回到這段聊天。",
  },
  es: {
    anonymous: "Anónimo",
    next: "Siguiente",
    nextLabel: "Siguiente: buscar a otra persona",
    menu: "Menú",
    leave: "Terminar el chat",
    block: "Bloquear a esta persona",
    report: "Denunciar",
    reportStatus: { sending: "Enviando denuncia…", done: "Denunciado" },
    blockStatus: { sending: "Bloqueando…", done: "Bloqueado" },
    confirmTitle: "¿Terminar este chat?",
    confirmBody: "Cuando termine, no podrás volver a este chat.",
  },
  fr: {
    anonymous: "Anonyme",
    next: "Suivant",
    nextLabel: "Suivant : trouver quelqu’un d’autre",
    menu: "Menu",
    leave: "Terminer la discussion",
    block: "Bloquer cette personne",
    report: "Signaler",
    reportStatus: { sending: "Envoi du signalement…", done: "Signalé" },
    blockStatus: { sending: "Blocage…", done: "Bloqué" },
    confirmTitle: "Terminer cette discussion ?",
    confirmBody: "Une fois terminée, vous ne pourrez plus revenir à cette discussion.",
  },
  th: {
    anonymous: "ไม่ระบุชื่อ",
    next: "คนถัดไป",
    nextLabel: "คนถัดไป: หาคู่สนทนาใหม่",
    menu: "เมนู",
    leave: "จบการสนทนา",
    block: "บล็อกคนนี้",
    report: "รายงาน",
    reportStatus: { sending: "กำลังส่งรายงาน…", done: "รายงานแล้ว" },
    blockStatus: { sending: "กำลังบล็อก…", done: "บล็อกแล้ว" },
    confirmTitle: "จบการสนทนานี้ไหม",
    confirmBody: "เมื่อจบแล้ว จะกลับมาที่การสนทนานี้ไม่ได้",
  },
};

const disabledItemClass =
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";

const itemClass = cx(
  "tap-target flex w-full items-center rounded-control px-4 text-left text-body font-bold",
  "cursor-pointer transition-colors ease-standard duration-fast hover:bg-accent",
);

/**
 * Top bar (UI-08): the partner on the left, Next and the ⋯ menu (end chat, reaction display, block,
 * report) on the right, in that reading and Tab order, in one row at every width (the partner's
 * nickname and place truncate). The menu is a disclosure (button + list of buttons) rather than an
 * ARIA `menu`, so Tab / Enter / Escape work without extra roles.
 */
export function ChatHeader({
  partner = {},
  onLeave,
  onNext,
  nextDisabled = false,
  onBlock,
  onReport,
  blockStatus = "available",
  reportStatus = "available",
  reactions,
}: ChatHeaderProps) {
  const copy = useCopy(HEADER_COPY);
  const farewellCopy = useCopy(FAREWELL_COPY);
  const { locale } = useLocale();
  const subdivisionName = useSubdivisionName(partner, locale);
  const age = partner.ageGroup && ageGroupLabel(partner.ageGroup, locale);
  const place = placeName(partner, locale, subdivisionName);
  const canBlock = canStartSafetyAction(blockStatus);
  const canReport = canStartSafetyAction(reportStatus);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const themeCopy = useCopy(THEME_COPY);
  const keepChattingRef = useRef<HTMLButtonElement>(null);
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
    <header
      className={cx(
        "relative z-10 grid items-center gap-x-2 bg-surface px-5 pt-[max(0.25rem,env(safe-area-inset-top))] pb-1",
        "grid-cols-[minmax(0,1fr)_auto_auto] [grid-template-areas:'partner_actions_menu']",
      )}
    >
      <div className="flex min-w-0 flex-col [grid-area:partner]">
        {/* The partner's nickname (plain text) or "anonymous". */}
        <h1 className="truncate text-lead font-bold text-text">
          {partner.nickname ?? copy.anonymous}
        </h1>
        {/* What they shared: age group, then the flag (named by the country) and the place. */}
        {(age || place) && (
          <p className="flex min-w-0 items-center gap-1.5 text-body text-muted">
            {age && <span className="shrink-0">{age}</span>}
            {age && place && <span aria-hidden="true">·</span>}
            {place && (
              <>
                <Flag region={partner.region} locale={locale} />
                <span className="truncate">{place}</span>
              </>
            )}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 [grid-area:actions]">
        <button
          type="button"
          disabled={nextDisabled}
          onClick={onNext}
          className="group tap-target grid cursor-pointer place-items-center rounded-pill disabled:cursor-not-allowed"
        >
          {/* Looks 32 px tall; the button around it is the 44 px target. */}
          <span
            className={cx(
              "inline-flex h-8 items-center gap-1.5 rounded-pill bg-brand px-3 text-body font-bold text-on-brand",
              "transition-[filter] ease-standard duration-fast group-hover:brightness-95",
              "group-disabled:opacity-50 group-disabled:group-hover:brightness-100",
            )}
          >
            <Shuffle aria-hidden="true" focusable="false" className="size-4" strokeWidth={2.5} />
            {/* One text for the accessible name, which starts with the visible label. */}
            <span aria-hidden="true">{copy.next}</span>
            <span className="sr-only">{copy.nextLabel}</span>
          </span>
        </button>
      </div>

      <button
        ref={triggerRef}
        type="button"
        aria-label={copy.menu}
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={() => setMenuOpen((open) => !open)}
        className={cx(
          // Pulled out by the icon's inset, so the dots line up with the content's right edge (px-5).
          "tap-target -mr-2.5 grid place-items-center rounded-pill text-primary [grid-area:menu]",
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
        className="absolute top-full right-4 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-card bg-surface p-2 shadow-raised"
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
          {reactions && (
            <li>
              <ReceivedReactionsSwitch store={reactions} />
            </li>
          )}
          <li>
            <ReceiveTranslationSwitch partnerAllows={partner.allowTranslation === true} />
          </li>
          {/* THEME-01: switch colors mid-chat; the chat, its draft and the connection stay. */}
          <li>
            <button
              type="button"
              className={cx(itemClass, "text-text")}
              onClick={() => choose(() => setThemeOpen(true))}
            >
              {themeCopy.title}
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

      <ThemeDialog open={themeOpen} onClose={() => setThemeOpen(false)} />

      {/* FAREWELL-01: leave with a canned goodbye, leave quietly, or stay; focus starts on staying. */}
      <Dialog
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title={copy.confirmTitle}
        description={copy.confirmBody}
        initialFocus={keepChattingRef}
        actions={
          <div className="flex w-full flex-col gap-3">
            <Button
              block
              onClick={() => {
                setConfirmLeave(false);
                onLeave(farewellCopy.farewell);
              }}
            >
              {farewellCopy.leaveWithGoodbye}
            </Button>
            <Button
              variant="secondary"
              block
              onClick={() => {
                setConfirmLeave(false);
                onLeave(null);
              }}
            >
              {farewellCopy.leaveQuietly}
            </Button>
            <Button
              ref={keepChattingRef}
              variant="ghost"
              block
              onClick={() => setConfirmLeave(false)}
            >
              {farewellCopy.cancel}
            </Button>
          </div>
        }
      >
        <p className="text-body text-muted [word-break:auto-phrase]">
          {farewellCopy.farewellPreview(farewellCopy.farewell)}
        </p>
      </Dialog>
    </header>
  );
}

/**
 * Shows or hides the partner's reactions. A switch, not an action: the menu stays open so the
 * new state can be read, and the state is written next to the label, not shown by color alone.
 */
function ReceivedReactionsSwitch({ store }: { store: ReactionStore }) {
  const { showReceived } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { locale } = useLocale();
  const copy = REACTION_COPY[locale];
  return (
    <button
      type="button"
      role="switch"
      aria-checked={showReceived}
      className={cx(itemClass, "justify-between gap-3 text-text")}
      onClick={() => store.setShowReceived(!showReceived)}
    >
      <span>{copy.showReceived}</span>
      <span
        aria-hidden="true"
        className={cx(
          "shrink-0 rounded-pill px-2 text-body",
          showReceived ? "bg-brand text-on-brand" : "bg-surface text-muted ring-1 ring-border",
        )}
      >
        {showReceived ? copy.on : copy.off}
      </span>
    </button>
  );
}

/**
 * Translates the partner's messages (TRANS-02): the receiver's switch, shared with the top page's setting. When it
 * is on but this partner did not allow translation, the switch says so.
 */
function ReceiveTranslationSwitch({ partnerAllows }: { partnerAllows: boolean }) {
  const { receive } = useTranslationSettings();
  const copy = useCopy(TRANSLATION_COPY);
  const hintId = useId();
  const blocked = receive && !partnerAllows;
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={receive}
        aria-describedby={blocked ? hintId : undefined}
        className={cx(itemClass, "justify-between gap-3 text-text")}
        onClick={() => setTranslationSettings({ receive: !receive })}
      >
        <span>{copy.menuReceive}</span>
        <span
          aria-hidden="true"
          className={cx(
            "shrink-0 rounded-pill px-2 text-body",
            receive ? "bg-brand text-on-brand" : "bg-surface text-muted ring-1 ring-border",
          )}
        >
          {receive ? copy.on : copy.off}
        </span>
      </button>
      {blocked && (
        <p id={hintId} className="px-4 pb-2 text-body text-muted">
          {copy.partnerNotAllowed}
        </p>
      )}
    </>
  );
}

/** The partner's subdivision in the viewer's language, once its country's names have loaded. */
function useSubdivisionName(partner: Profile, locale: Locale): string | undefined {
  const names = useSubdivisionNames(partner.subdivision ? (partner.region ?? "") : "", locale);
  return partner.subdivision && names.status === "ready"
    ? names.names.get(partner.subdivision)
    : undefined;
}
