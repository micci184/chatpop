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

/**
 * Height of the visible viewport. `100dvh` is the baseline; where the soft keyboard shrinks only
 * the visual viewport (iOS Safari), its height keeps the composer above the keyboard.
 */
function useVisualViewportHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setHeight(viewport.height);
    update();
    viewport.addEventListener("resize", update);
    return () => viewport.removeEventListener("resize", update);
  }, []);
  return height;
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
  const viewportHeight = useVisualViewportHeight();

  return (
    <div
      className="flex h-dvh w-full justify-center overflow-hidden bg-background"
      style={viewportHeight ? { height: viewportHeight } : undefined}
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
