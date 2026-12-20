import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Bubble, Button } from "../../components";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { type Localized, useCopy } from "../../i18n/locale";
import { TRANSLATION_COPY } from "../translation/copy";
import type { MessageTranslation } from "../translation/useTranslations";
import type { ChatMessage, OwnChatMessage, SendFailure } from "./chatState";
import { AlertIcon, ArrowDownIcon } from "./icons";

export interface MessageListProps {
  messages: readonly ChatMessage[];
  partnerTyping: boolean;
  onRetry: (key: string) => void;
  /** A layer drawn over the list without taking part in its layout (the reaction overlay). */
  overlay?: ReactNode;
  /** Translations of partner messages by key (TRANS-02); shown beside the original, never replacing it. */
  translations?: ReadonlyMap<string, MessageTranslation> | undefined;
}

/** Shown at the top of every conversation (the landing page links the Terms that hold the full rules). */
export const CHAT_SAFETY_NOTE =
  "名前や連絡先は送らないでね。出会い目的・嫌がらせ・勧誘は禁止です。";

export const CHAT_SAFETY_NOTE_I18N: Localized<string> = {
  ja: CHAT_SAFETY_NOTE,
  en: "Don't share your name or contact details. Dating, harassment and solicitation are not allowed.",
  ko: "이름이나 연락처는 보내지 마세요. 만남 목적, 괴롭힘, 권유는 금지입니다.",
  "zh-Hans": "请勿发送姓名或联系方式。禁止交友约会、骚扰和招揽。",
  "zh-Hant": "請勿傳送姓名或聯絡方式。禁止交友約會、騷擾和招攬。",
  es: "No compartas tu nombre ni tus datos de contacto. No se permiten citas, acoso ni captación.",
  fr: "Ne partagez ni votre nom ni vos coordonnées. Les rencontres, le harcèlement et le démarchage sont interdits.",
  th: "อย่าเปิดเผยชื่อหรือช่องทางติดต่อของคุณ ห้ามหาคู่เดท ห้ามคุกคาม และห้ามชักชวน",
};

/** Within this distance of the bottom the list counts as "at the bottom" and follows new messages. */
export const NEAR_BOTTOM_PX = 48;

interface MessageListCopy {
  failure: Record<SendFailure, string>;
  sending: string;
  sent: string;
  retry: string;
  region: string;
  empty: string;
  typing: string;
  newMessages: (count: number) => string;
}

export const MESSAGE_LIST_COPY: Localized<MessageListCopy> = {
  ja: {
    failure: {
      rate_limited: "送信が続いたため送れませんでした。少し待つと再送信できます。",
      ended: "会話が終了したため送信できませんでした。",
      invalid: "送信できない内容のため送信できませんでした。",
      error: "送信できませんでした。",
      disconnected: "接続が切れたため送信できませんでした。",
    },
    sending: "送信中…",
    sent: "送信済み",
    retry: "再送信",
    region: "会話",
    empty: "マッチしました。気軽にあいさつしてみよう。",
    typing: "相手が入力中…",
    newMessages: (count) => `新しいメッセージ ${count}件`,
  },
  en: {
    failure: {
      rate_limited: "Not sent: you sent too many in a row. You can resend in a moment.",
      ended: "Not sent: the chat has ended.",
      invalid: "Not sent: this message can't be sent.",
      error: "Couldn't send.",
      disconnected: "Not sent: the connection dropped.",
    },
    sending: "Sending…",
    // `chat.ack` = the server accepted it. Never worded as delivered or read.
    sent: "Sent",
    retry: "Resend",
    region: "Conversation",
    empty: "You're matched. Go ahead and say hi.",
    typing: "They're typing…",
    newMessages: (count) => (count === 1 ? "1 new message" : `${count} new messages`),
  },
  ko: {
    failure: {
      rate_limited: "연속으로 보내서 전송되지 않았습니다. 잠시 후 다시 보낼 수 있습니다.",
      ended: "대화가 종료되어 전송되지 않았습니다.",
      invalid: "보낼 수 없는 내용이라 전송되지 않았습니다.",
      error: "전송하지 못했습니다.",
      disconnected: "연결이 끊겨 전송되지 않았습니다.",
    },
    sending: "보내는 중…",
    sent: "전송됨",
    retry: "다시 보내기",
    region: "대화",
    empty: "매칭되었습니다. 가볍게 인사해 보세요.",
    typing: "상대가 입력 중…",
    newMessages: (count) => `새 메시지 ${count}개`,
  },
  "zh-Hans": {
    failure: {
      rate_limited: "发送过于频繁，未能发送。稍等片刻即可重新发送。",
      ended: "聊天已结束，未能发送。",
      invalid: "内容无法发送。",
      error: "发送失败。",
      disconnected: "连接已断开，未能发送。",
    },
    sending: "发送中…",
    sent: "已发送",
    retry: "重新发送",
    region: "聊天内容",
    empty: "匹配成功。打个招呼吧。",
    typing: "对方正在输入…",
    newMessages: (count) => `${count} 条新消息`,
  },
  "zh-Hant": {
    failure: {
      rate_limited: "傳送過於頻繁，未能傳送。稍等一下即可重新傳送。",
      ended: "聊天已結束，未能傳送。",
      invalid: "內容無法傳送。",
      error: "傳送失敗。",
      disconnected: "連線已中斷，未能傳送。",
    },
    sending: "傳送中…",
    sent: "已傳送",
    retry: "重新傳送",
    region: "聊天內容",
    empty: "配對成功。打個招呼吧。",
    typing: "對方正在輸入…",
    newMessages: (count) => `${count} 則新訊息`,
  },
  es: {
    failure: {
      rate_limited: "No enviado: enviaste demasiados seguidos. Podrás reenviarlo en un momento.",
      ended: "No enviado: el chat ha terminado.",
      invalid: "No enviado: este mensaje no se puede enviar.",
      error: "No se pudo enviar.",
      disconnected: "No enviado: se perdió la conexión.",
    },
    sending: "Enviando…",
    sent: "Enviado",
    retry: "Reenviar",
    region: "Conversación",
    empty: "Ya tienes pareja de chat. Anímate a saludar.",
    typing: "Está escribiendo…",
    newMessages: (count) => (count === 1 ? "1 mensaje nuevo" : `${count} mensajes nuevos`),
  },
  fr: {
    failure: {
      rate_limited:
        "Non envoyé : trop de messages d’affilée. Vous pourrez le renvoyer dans un instant.",
      ended: "Non envoyé : la discussion est terminée.",
      invalid: "Non envoyé : ce message ne peut pas être envoyé.",
      error: "Envoi impossible.",
      disconnected: "Non envoyé : la connexion a été perdue.",
    },
    sending: "Envoi…",
    sent: "Envoyé",
    retry: "Renvoyer",
    region: "Conversation",
    empty: "C’est parti ! N’hésitez pas à dire bonjour.",
    typing: "L’autre personne écrit…",
    newMessages: (count) => (count === 1 ? "1 nouveau message" : `${count} nouveaux messages`),
  },
  th: {
    failure: {
      rate_limited: "ส่งไม่สำเร็จ: ส่งติดต่อกันมากเกินไป รอสักครู่แล้วส่งใหม่ได้",
      ended: "ส่งไม่สำเร็จ: การสนทนาจบแล้ว",
      invalid: "ส่งไม่สำเร็จ: ข้อความนี้ส่งไม่ได้",
      error: "ส่งไม่สำเร็จ",
      disconnected: "ส่งไม่สำเร็จ: การเชื่อมต่อขาดหาย",
    },
    sending: "กำลังส่ง…",
    sent: "ส่งแล้ว",
    retry: "ส่งอีกครั้ง",
    region: "การสนทนา",
    empty: "จับคู่แล้ว ลองทักทายดูสิ",
    typing: "คู่สนทนากำลังพิมพ์…",
    newMessages: (count) => `ข้อความใหม่ ${count} ข้อความ`,
  },
};

/** Fallback end of a programmatic smooth scroll where `scrollend` is not supported. */
const SMOOTH_SCROLL_MAX_MS = 1_000;

function OwnStatus({
  message,
  showSent,
  onRetry,
}: {
  message: OwnChatMessage;
  showSent: boolean;
  onRetry: (key: string) => void;
}) {
  const copy = useCopy(MESSAGE_LIST_COPY);
  if (message.status === "sending") {
    return <p className="px-2 text-body text-muted">{copy.sending}</p>;
  }
  if (message.status === "sent") {
    // `chat.ack` = the server accepted it. Never worded as delivered or read.
    return showSent ? <p className="px-2 text-body text-muted">{copy.sent}</p> : null;
  }
  const failure = message.failure ?? "error";
  const retryable = failure === "error" || failure === "rate_limited";
  return (
    <div className="flex max-w-[80%] flex-col items-end gap-1 px-2 text-right">
      <p className="text-body font-bold text-danger">
        <AlertIcon className="mr-1 inline size-4 align-[-0.125em]" />
        {copy.failure[failure]}
      </p>
      {retryable && (
        <Button
          variant="secondary"
          shape="rounded"
          disabled={!message.canRetry}
          onClick={() => onRetry(message.key)}
        >
          {copy.retry}
        </Button>
      )}
    </div>
  );
}

/**
 * One message row. Memoized: the reducer keeps unchanged messages by identity, so only rows whose
 * message (or "latest sent" flag) changed re-render.
 */
const MessageRow = memo(function MessageRow({
  message,
  showSent,
  onRetry,
  translation,
}: {
  message: ChatMessage;
  showSent: boolean;
  onRetry: (key: string) => void;
  translation: MessageTranslation | undefined;
}) {
  if (message.author === "partner" && translation) {
    return <TranslatedRow text={message.text} translation={translation} />;
  }
  return (
    <li className={message.author === "own" ? "flex flex-col items-end gap-1" : "flex flex-col"}>
      <Bubble author={message.author} text={message.text} />
      {message.author === "own" && (
        <OwnStatus message={message} showSent={showSent} onRetry={onRetry} />
      )}
    </li>
  );
});

/**
 * A partner message with its translation (TRANS-02): the translation in the bubble, marked as machine-made in
 * words (not by color), and one button that switches between the translation and the original. Still the same row in the same
 * place; nothing here is announced as a new message. While translating, or when it failed, the original stays
 * with a quiet note.
 */
function TranslatedRow({ text, translation }: { text: string; translation: MessageTranslation }) {
  const copy = useCopy(TRANSLATION_COPY);
  const [showOriginal, setShowOriginal] = useState(false);
  if (translation.status !== "done") {
    return (
      <li className="flex flex-col gap-1">
        <Bubble author="partner" text={text} />
        <p className="px-2 text-body text-muted">
          {translation.status === "pending" ? copy.translating : copy.failed}
        </p>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-1">
      <Bubble author="partner" text={showOriginal ? text : translation.text} />
      <p className="flex flex-wrap items-center gap-x-1 px-2 text-body text-muted">
        <span>{showOriginal ? copy.originalMarker : copy.marker}</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setShowOriginal((value) => !value)}
          className="tap-target -my-2 cursor-pointer rounded-control px-2 font-bold text-primary underline-offset-2 transition-colors ease-standard duration-fast hover:bg-accent hover:underline"
        >
          {showOriginal ? copy.showTranslation : copy.showOriginal}
        </button>
      </p>
    </li>
  );
}

/**
 * The conversation. Follows new messages only while the user is at the bottom; when they are
 * reading history, the position is kept and a "new messages" button appears instead.
 */
export function MessageList({
  messages,
  partnerTyping,
  onRetry,
  overlay,
  translations,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastKey = useRef<string | undefined>(undefined);
  // While a programmatic smooth scroll runs, its intermediate scroll events are not the user
  // leaving the bottom; they must not reset `atBottom`.
  const smoothScroll = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [unread, setUnread] = useState(0);
  const reducedMotion = useReducedMotion();
  const copy = useCopy(MESSAGE_LIST_COPY);
  const safetyNote = useCopy(CHAT_SAFETY_NOTE_I18N);

  const endSmoothScroll = useCallback(() => {
    if (smoothScroll.current !== null) clearTimeout(smoothScroll.current);
    smoothScroll.current = null;
  }, []);
  useEffect(() => endSmoothScroll, [endSmoothScroll]);

  const scrollToBottom = useCallback(
    (smooth: boolean) => {
      const el = scrollRef.current;
      if (!el) return;
      atBottom.current = true;
      endSmoothScroll();
      if (smooth && !reducedMotion && typeof el.scrollTo === "function") {
        smoothScroll.current = setTimeout(endSmoothScroll, SMOOTH_SCROLL_MAX_MS);
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      } else {
        el.scrollTop = el.scrollHeight;
      }
    },
    [endSmoothScroll, reducedMotion],
  );

  useLayoutEffect(() => {
    const last = messages.at(-1);
    const previousKey = lastKey.current;
    lastKey.current = last?.key;
    const appended = last !== undefined && last.key !== previousKey;

    // The user's own new message, or the user is already following: stay at the bottom.
    if (atBottom.current || (appended && last.author === "own")) {
      scrollToBottom(false);
      setUnread(0);
      return;
    }
    if (appended) {
      const from = messages.findIndex((m) => m.key === previousKey) + 1;
      const fresh = messages.slice(from).filter((m) => m.author === "partner").length;
      if (fresh > 0) setUnread((n) => n + fresh);
    }
  }, [messages, scrollToBottom]);

  // A translation or its note changes a row's height; keep following if the user was at the bottom.
  useLayoutEffect(() => {
    if (translations && atBottom.current) scrollToBottom(false);
  }, [translations, scrollToBottom]);

  // The typing indicator grows the content; keep following if the user was at the bottom.
  useLayoutEffect(() => {
    if (partnerTyping && atBottom.current) scrollToBottom(false);
  }, [partnerTyping, scrollToBottom]);

  // Keep the bottom in view when the list shrinks (soft keyboard, composer growing).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const lastSentKey = messages.findLast((m) => m.author === "own" && m.status === "sent")?.key;

  return (
    <div className="relative min-h-0 flex-1">
      <section
        ref={scrollRef}
        aria-label={copy.region}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard reachable
        tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget;
          const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
          if (smoothScroll.current !== null) {
            if (nearBottom) endSmoothScroll();
            return;
          }
          atBottom.current = nearBottom;
          if (nearBottom) setUnread(0);
        }}
        // The user taking over (wheel, touch) or the browser finishing ends the programmatic scroll.
        onWheel={endSmoothScroll}
        onTouchStart={endSmoothScroll}
        onScrollEnd={endSmoothScroll}
        // `relative`: visually hidden (absolutely positioned) text in the bubbles must stay inside
        // this scroller. Otherwise it overflows the screen box, which the browser then scrolls to
        // reveal the caret while typing, pushing the header off screen. The focus ring is drawn
        // inside: outside it would be clipped by the screen's edges.
        className="relative h-full overflow-y-auto overscroll-contain px-5 py-4 focus-visible:-outline-offset-3"
      >
        {/* The usage rules, where they matter: at the top of every conversation, scrolling with it. */}
        <p className="mx-auto mb-4 w-fit max-w-full rounded-control bg-accent px-4 py-2 text-center text-body text-balance text-text [word-break:auto-phrase]">
          {safetyNote}
        </p>
        {messages.length === 0 && (
          <p className="py-4 text-center text-body text-muted">{copy.empty}</p>
        )}
        <ol className="flex flex-col gap-3">
          {messages.map((m) => (
            <MessageRow
              key={m.key}
              message={m}
              showSent={m.key === lastSentKey}
              onRetry={onRetry}
              translation={translations?.get(m.key)}
            />
          ))}
        </ol>
        {partnerTyping && (
          <p className="mt-3 flex items-center gap-3 text-body text-muted">
            <span aria-hidden="true" className="flex gap-1.5 rounded-pill bg-accent px-4 py-3">
              <span className="size-2 rounded-pill bg-muted" />
              <span className="size-2 rounded-pill bg-muted" />
              <span className="size-2 rounded-pill bg-muted" />
            </span>
            {copy.typing}
          </p>
        )}
      </section>
      {overlay}

      {unread > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <Button
            className="pointer-events-auto shadow-raised"
            onClick={() => {
              scrollToBottom(true);
              setUnread(0);
            }}
          >
            <ArrowDownIcon className="size-5" />
            {copy.newMessages(unread)}
          </Button>
        </div>
      )}
    </div>
  );
}
