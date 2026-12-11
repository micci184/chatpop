import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "./chatState";

interface Announcement {
  id: number;
  text: string;
}

/**
 * Polite live region for screen readers. Kept deliberately quiet: it announces new partner
 * messages (the latest one when several arrive together) and own messages that failed to send.
 * Own sends, acks, typing and history present at mount are not announced.
 */
export function ChatAnnouncer({ messages }: { messages: readonly ChatMessage[] }) {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const seen = useRef<Map<string, string> | null>(null);
  const counter = useRef(0);

  useEffect(() => {
    const previous = seen.current;
    const next = new Map<string, string>();
    for (const m of messages) next.set(m.key, m.author === "own" ? m.status : "partner");
    seen.current = next;
    if (previous === null) return;

    const freshPartner = messages.filter((m) => m.author === "partner" && !previous.has(m.key));
    const newlyFailed = messages.some(
      (m) => m.author === "own" && m.status === "failed" && previous.get(m.key) !== "failed",
    );
    const latest = freshPartner.at(-1);
    let text: string | null = null;
    if (latest) {
      text =
        freshPartner.length > 1
          ? `相手から${freshPartner.length}件のメッセージ。最新: ${latest.text}`
          : `相手: ${latest.text}`;
    } else if (newlyFailed) {
      text = "メッセージを送信できませんでした。";
    }
    if (text !== null) {
      counter.current += 1;
      setAnnouncement({ id: counter.current, text });
    }
  }, [messages]);

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {/* A new element per announcement, so repeating the same text is announced again. */}
      {announcement && <p key={announcement.id}>{announcement.text}</p>}
    </div>
  );
}
