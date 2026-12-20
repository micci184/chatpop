import { useEffect, useState } from "react";
import type { Profile } from "../../shared/schemas";
import type { ReportReason } from "../../shared/types";
import { ChatAnnouncer } from "../features/chat/ChatAnnouncer";
import { ChatHeader } from "../features/chat/ChatHeader";
import { Composer } from "../features/chat/Composer";
import type { ChatMessage } from "../features/chat/chatState";
import { CHAT_DOCUMENT_TITLE_I18N } from "../features/chat/copy";
import { MessageList } from "../features/chat/MessageList";
import { StampToast } from "../features/passport/StampToast";
import { ReactionBar } from "../features/reactions/ReactionBar";
import { ReactionOverlay } from "../features/reactions/ReactionOverlay";
import type { ReactionStore } from "../features/reactions/store";
import { BlockDialog } from "../features/safety/BlockDialog";
import { ReportDialog } from "../features/safety/ReportDialog";
import {
  canStartSafetyAction,
  type SafetyActionStatus,
  safetyStatusText,
} from "../features/safety/status";
import { useTranslationSettings } from "../features/translation/TranslationSettings";
import type { TranslationEnvironment } from "../features/translation/translator";
import { useTranslations } from "../features/translation/useTranslations";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useLocale } from "../i18n/locale";
import { cx } from "../lib/cx";

/**
 * Props of the chat screen: a view of `ChatState` plus intents. `useChatController` provides
 * all of them; the screen itself never talks to the network.
 */
export interface ChatPageProps {
  /** What the partner shared in `match.found`; shown in the header. */
  partner?: Profile | undefined;
  messages: readonly ChatMessage[];
  partnerTyping: boolean;
  /** Normalized text that passed the shared rules (`chat.send`). */
  onSend: (text: string) => void;
  /** Re-send a failed message by key. */
  onRetry: (key: string) => void;
  /** Local typing state; the controller throttles `chat.typing`. */
  onTyping: (typing: boolean) => void;
  /** The user confirmed ending the chat (`chat.leave`). */
  onLeave: () => void;
  /** "Next" (UI-08): leave and search again at once. */
  onNext: () => void;
  /** The user confirmed blocking the partner in the block dialog (`chat.block`, wired by I-21). */
  onBlock: () => void;
  /** The user submitted the report dialog with a reason (`chat.report`, wired by I-21). */
  onReport: (reason: ReportReason) => void;
  /**
   * Report progress for the current match, driven by I-21 from `chat.reported` / `error`
   * (default `available`). While `sending` and after `done` the menu entry is disabled, so one
   * match is reported at most once; `failed` allows another try. Progress is shown and announced.
   */
  reportStatus?: SafetyActionStatus | undefined;
  /**
   * Block progress for the current match (default `available`). A successful block also ends the
   * chat (`chat.ended{blocked}`), so `done` is normally replaced by the end screen right away.
   */
  blockStatus?: SafetyActionStatus | undefined;
  /**
   * POP Reactions of this match (#83): the buttons above the composer and the floating layer over the
   * messages. Left out (gallery, previews), the screen has no reactions.
   */
  reactions?: ReactionStore | undefined;
  /** Test seam for translating received messages (TRANS-02); the browser's by default. */
  translationEnvironment?: TranslationEnvironment | undefined;
}

interface ViewportBox {
  height: number;
  offsetTop: number;
}

/**
 * The visible viewport while it differs from the layout viewport only because of the soft
 * keyboard. `100dvh` is the baseline (and, with `interactive-widget=resizes-content` in
 * index.html, already correct on Chrome for Android). iOS Safari shrinks and scrolls only the
 * visual viewport, so its height and `offsetTop` keep the composer above the keyboard there.
 * Pinch-zoom also changes the visual viewport; it is ignored (scale ≠ 1). Not yet verified on a
 * real iOS device.
 */
function useKeyboardViewport(): ViewportBox | null {
  const [box, setBox] = useState<ViewportBox | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const zoomed = Math.abs(viewport.scale - 1) > 0.01;
      const keyboard = viewport.height < window.innerHeight - 1 || viewport.offsetTop > 0;
      setBox(
        !zoomed && keyboard ? { height: viewport.height, offsetTop: viewport.offsetTop } : null,
      );
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return box;
}

/** Chat screen: top bar with the end menu, the conversation, and the fixed composer. */
export function ChatPage({
  partner,
  messages,
  partnerTyping,
  onSend,
  onRetry,
  onTyping,
  onLeave,
  onNext,
  onBlock,
  onReport,
  reportStatus = "available",
  blockStatus = "available",
  reactions,
  translationEnvironment,
}: ChatPageProps) {
  const { locale } = useLocale();
  // Translation runs only with both consents: the partner's flag from `match.found` and this reader's switch.
  const { receive } = useTranslationSettings();
  const translations = useTranslations(
    messages,
    receive && partner?.allowTranslation === true,
    locale,
    translationEnvironment,
  );
  useDocumentTitle(CHAT_DOCUMENT_TITLE_I18N[locale]);
  const keyboardViewport = useKeyboardViewport();
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  // "End chat" was confirmed: its `chat.leave` is on the way, so Next must not send a second one.
  const [leaving, setLeaving] = useState(false);

  return (
    <div
      // Nothing may overflow this box: the browser still scrolls an `overflow: hidden` box to show
      // the caret, which would shift the whole screen (see MessageList's scroller).
      className="fixed inset-x-0 top-0 flex h-dvh w-full justify-center overflow-hidden bg-background"
      style={
        keyboardViewport
          ? {
              height: keyboardViewport.height,
              transform: `translateY(${keyboardViewport.offsetTop}px)`,
            }
          : undefined
      }
    >
      <main className="flex h-full w-full max-w-content flex-col bg-surface pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] sm:border-x-2 sm:border-accent">
        <ChatHeader
          partner={partner}
          onLeave={(farewell) => {
            setLeaving(true);
            // The goodbye goes first on the same socket, so the partner reads it before `chat.ended`.
            // A goodbye the server refuses (rate limit, a chat that just ended) never holds up leaving.
            if (farewell !== null) onSend(farewell);
            onLeave();
          }}
          onNext={onNext}
          nextDisabled={leaving}
          onBlock={() => setBlockOpen(true)}
          onReport={() => setReportOpen(true)}
          blockStatus={blockStatus}
          reportStatus={reportStatus}
          reactions={reactions}
        />
        <SafetyNotice reportStatus={reportStatus} blockStatus={blockStatus} />
        <StampToast />
        <MessageList
          messages={messages}
          partnerTyping={partnerTyping}
          onRetry={onRetry}
          overlay={reactions && <ReactionOverlay store={reactions} />}
          translations={translations}
        />
        {reactions && <ReactionBar store={reactions} />}
        <Composer onSend={onSend} onTyping={onTyping} />
        <ChatAnnouncer messages={messages} reactions={reactions} />
        <BlockDialog
          open={blockOpen && canStartSafetyAction(blockStatus)}
          chatActive
          onClose={() => setBlockOpen(false)}
          onConfirm={() => {
            setBlockOpen(false);
            onBlock();
          }}
        />
        <ReportDialog
          open={reportOpen && canStartSafetyAction(reportStatus)}
          onClose={() => setReportOpen(false)}
          onSubmit={(reason) => {
            setReportOpen(false);
            onReport(reason);
          }}
        />
      </main>
    </div>
  );
}

/**
 * One-line report / block progress under the header. The `status` region is always rendered so
 * changes are announced; it takes no space while empty. Text stays `text` on accent (danger text
 * on accent fails AA, see design-tokens.md); a failure is marked by weight and wording.
 */
function SafetyNotice({
  reportStatus,
  blockStatus,
}: {
  reportStatus: SafetyActionStatus;
  blockStatus: SafetyActionStatus;
}) {
  const { locale } = useLocale();
  const lines = [
    { key: "block", status: blockStatus, text: safetyStatusText("block", blockStatus, locale) },
    { key: "report", status: reportStatus, text: safetyStatusText("report", reportStatus, locale) },
  ].filter((line) => line.text !== null);
  return (
    <div role="status" className={cx(lines.length > 0 && "bg-accent px-4 py-2")}>
      {lines.map((line) => (
        <p
          key={line.key}
          className={cx("text-body text-text", line.status === "failed" && "font-bold")}
        >
          {line.text}
        </p>
      ))}
    </div>
  );
}
