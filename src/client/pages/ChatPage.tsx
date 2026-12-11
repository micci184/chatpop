import { useEffect, useState } from "react";
import { ChatAnnouncer } from "../features/chat/ChatAnnouncer";
import { ChatHeader } from "../features/chat/ChatHeader";
import { Composer } from "../features/chat/Composer";
import type { ChatMessage } from "../features/chat/chatState";
import { MessageList } from "../features/chat/MessageList";

/**
 * Props of the chat screen: a view of `ChatState` plus intents. `useChatController` provides
 * all of them; the screen itself never talks to the network.
 */
export interface ChatPageProps {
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
  /** Block entry (I-21). */
  onBlock: () => void;
  /** Report entry (I-21). */
  onReport: () => void;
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
  messages,
  partnerTyping,
  onSend,
  onRetry,
  onTyping,
  onLeave,
  onBlock,
  onReport,
}: ChatPageProps) {
  const keyboardViewport = useKeyboardViewport();

  return (
    <div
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
      <main className="flex h-full w-full max-w-content flex-col bg-surface pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] sm:shadow-raised">
        <ChatHeader onLeave={onLeave} onBlock={onBlock} onReport={onReport} />
        <MessageList messages={messages} partnerTyping={partnerTyping} onRetry={onRetry} />
        <Composer onSend={onSend} onTyping={onTyping} />
        <ChatAnnouncer messages={messages} />
      </main>
    </div>
  );
}
