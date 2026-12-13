import { useCallback, useEffect } from "react";
import type { Profile } from "../../../shared/schemas";
import type { ClientEvent, MatchId, ReportReason } from "../../../shared/types";
import { ChatPage } from "../../pages/ChatPage";
import { useChatController } from "../chat/useChatController";
import { isReactionEvent } from "../reactions/store";
import { useReactions } from "../reactions/useReactions";
import type { SafetyState } from "./flow";
import type { ChatEventListener, ChatScreenEvent } from "./useChatFlow";

export interface ChatScreenProps {
  matchId: MatchId;
  /** What the partner shared in `match.found`. */
  partner: Profile;
  send: (event: ClientEvent) => void;
  subscribe: (matchId: MatchId, listener: ChatEventListener) => () => void;
  safety: SafetyState;
  onBlock: () => void;
  onReport: (reason: ReportReason) => void;
  /** "Next": leave and search again at once (UI-08). */
  onNext: () => void;
}

/**
 * The chat screen for one match, wired to the connection. Mount it with `key={matchId}`: its
 * controller holds the conversation (and the composer its draft) in memory only, so both are
 * discarded when the chat ends and the screen unmounts. Nothing carries over to the next match.
 * POP Reactions have their own store (`useReactions`), so a reaction re-renders only the reaction bar
 * and overlay; `chat.ended` reaches both the conversation and the reactions.
 */
export function ChatScreen({
  matchId,
  partner,
  send,
  subscribe,
  safety,
  onBlock,
  onReport,
  onNext,
}: ChatScreenProps) {
  const chat = useChatController({ matchId, send });
  const reactions = useReactions(matchId, send);
  const receiveChat = chat.receive;
  const receive = useCallback(
    (event: ChatScreenEvent) => {
      if (event.type === "chat.ended") reactions.receive(event);
      if (isReactionEvent(event)) reactions.receive(event);
      else receiveChat(event);
    },
    [reactions, receiveChat],
  );
  useEffect(() => subscribe(matchId, receive), [subscribe, matchId, receive]);

  return (
    <ChatPage
      partner={partner}
      messages={chat.state.messages}
      partnerTyping={chat.state.partnerTyping}
      onSend={chat.sendMessage}
      onRetry={chat.retry}
      onTyping={chat.setTyping}
      onLeave={chat.leave}
      onNext={onNext}
      onBlock={onBlock}
      onReport={onReport}
      blockStatus={safety.block}
      reportStatus={safety.report}
      reactions={reactions}
    />
  );
}
