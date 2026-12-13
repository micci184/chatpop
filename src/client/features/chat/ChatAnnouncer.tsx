import { useCallback, useEffect, useRef, useState } from "react";
import type { Reaction } from "../../../shared/types";
import { type Localized, useLocale } from "../../i18n/locale";
import { REACTION_COPY } from "../reactions/copy";
import type { ReactionStore } from "../reactions/store";
import type { ChatMessage } from "./chatState";

/**
 * Received reactions are spoken at most once per this many ms, the latest one only, and never
 * sooner than this after a message announcement: messages come first (docs/pop-reactions-plan.md §9).
 */
export const REACTION_ANNOUNCE_GAP_MS = 3000;

export const ANNOUNCER_COPY: Localized<{
  partner: (text: string) => string;
  many: (count: number, latest: string) => string;
  failed: string;
}> = {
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
  ko: {
    partner: (text) => `상대: ${text}`,
    many: (count, latest) => `상대에게서 메시지 ${count}개. 최신: ${latest}`,
    failed: "메시지를 보내지 못했습니다.",
  },
  "zh-Hans": {
    partner: (text) => `对方：${text}`,
    many: (count, latest) => `对方发来 ${count} 条消息。最新：${latest}`,
    failed: "消息发送失败。",
  },
  "zh-Hant": {
    partner: (text) => `對方：${text}`,
    many: (count, latest) => `對方傳來 ${count} 則訊息。最新：${latest}`,
    failed: "訊息傳送失敗。",
  },
  es: {
    partner: (text) => `La otra persona: ${text}`,
    many: (count, latest) => `${count} mensajes de la otra persona. Último: ${latest}`,
    failed: "No se pudo enviar tu mensaje.",
  },
  fr: {
    partner: (text) => `L’autre personne : ${text}`,
    many: (count, latest) => `${count} messages de l’autre personne. Dernier : ${latest}`,
    failed: "Votre message n’a pas pu être envoyé.",
  },
  th: {
    partner: (text) => `คู่สนทนา: ${text}`,
    many: (count, latest) => `ข้อความจากคู่สนทนา ${count} ข้อความ ล่าสุด: ${latest}`,
    failed: "ส่งข้อความไม่สำเร็จ",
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
 *
 * With `reactions`, the partner's reactions are announced too ("Partner reacted: Good"), coalesced:
 * at most one per `REACTION_ANNOUNCE_GAP_MS`, the latest kind, and held back while a message
 * was announced less than that long ago. Own reactions are not announced; hidden ones never are.
 */
export function ChatAnnouncer({
  messages,
  reactions,
}: {
  messages: readonly ChatMessage[];
  reactions?: ReactionStore | undefined;
}) {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const seen = useRef<Map<string, string> | null>(null);
  const counter = useRef(0);
  const { locale } = useLocale();
  // Read through a ref: a language switch alone must not announce anything.
  const copyRef = useRef(ANNOUNCER_COPY[locale]);
  copyRef.current = ANNOUNCER_COPY[locale];
  const reactionCopyRef = useRef(REACTION_COPY[locale]);
  reactionCopyRef.current = REACTION_COPY[locale];
  const lastMessageAt = useRef(Number.NEGATIVE_INFINITY);

  const announce = useCallback((text: string) => {
    counter.current += 1;
    setAnnouncement({ id: counter.current, text });
  }, []);

  useEffect(() => {
    if (!reactions) return;
    let lastSeq = reactions.getSnapshot().received?.seq ?? 0;
    let lastReactionAt = Number.NEGATIVE_INFINITY;
    let pending: Reaction | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const flush = () => {
      clear();
      if (pending === null) return;
      const due = Math.max(lastReactionAt, lastMessageAt.current) + REACTION_ANNOUNCE_GAP_MS;
      const now = Date.now();
      if (now < due) {
        timer = setTimeout(flush, due - now);
        return;
      }
      const copy = reactionCopyRef.current;
      announce(copy.received(copy.names[pending]));
      lastReactionAt = now;
      pending = null;
    };
    const unsubscribe = reactions.subscribe(() => {
      const { showReceived, received } = reactions.getSnapshot();
      if (!showReceived) {
        pending = null;
        clear();
        return;
      }
      if (received && received.seq > lastSeq) {
        lastSeq = received.seq;
        pending = received.reaction;
        flush();
      }
    });
    return () => {
      unsubscribe();
      clear();
    };
  }, [reactions, announce]);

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
      if (latest) lastMessageAt.current = Date.now();
      announce(text);
    }
  }, [messages, announce]);

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {/* A new element per announcement, so repeating the same text is announced again. */}
      {announcement && <p key={announcement.id}>{announcement.text}</p>}
    </div>
  );
}
