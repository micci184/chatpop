import { useEffect, useRef, useState } from "react";
import { type Locale, useLocale } from "../../i18n/locale";
import type { ChatMessage } from "./chatState";

const ANNOUNCER_COPY: Record<
  Locale,
  {
    partner: (text: string) => string;
    many: (count: number, latest: string) => string;
    failed: string;
  }
> = {
  ja: {
    partner: (text) => `相手: ${text}`,
    many: (count, latest) => `相手から${count}件のメッセージ。最新: ${latest}`,
    failed: "メッセージを送信できませんでした。",
  },
  en: {
    partner: (text) => `Them: ${text}`,
    many: (count, latest) => `${count} messages from them. Latest: ${latest}`,
    failed: "Your message couldn't be sent.",
  },
};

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
  const { locale } = useLocale();
  // Read through a ref: a language switch alone must not announce anything.
  const copyRef = useRef(ANNOUNCER_COPY[locale]);
  copyRef.current = ANNOUNCER_COPY[locale];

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
    const copy = copyRef.current;
    let text: string | null = null;
    if (latest) {
      text =
        freshPartner.length > 1
          ? copy.many(freshPartner.length, latest.text)
          : copy.partner(latest.text);
    } else if (newlyFailed) {
      text = copy.failed;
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
