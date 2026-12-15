import { useEffect, useRef } from "react";
import { PROTOCOL_VERSION } from "../../shared/protocol";
import type { ClientEvent } from "../../shared/types";
import type { ChatMessage, ChatServerEvent } from "../features/chat/chatState";
import { useChatController } from "../features/chat/useChatController";
import { addStamp } from "../features/passport/store";
import { ChatPage } from "../pages/ChatPage";

/**
 * Dev-only chat preview with a mock server (no network). Open `/?gallery=chat` while running
 * `pnpm dev`. `/stamp CC` adds a demo POP Passport stamp for country CC to this browser (shows the new-stamp
 * notice; unsigned, so a backup refuses it; reset it in /passport/settings). Messages starting with the
 * commands `/fail`, `/rate` or `/end` are rejected with
 * `internal_error`, `rate_limited` or `stale_match`; anything else is acknowledged and answered
 * by the mock partner.
 */
export function ChatPreview() {
  return <ChatDemo />;
}

const MATCH_ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

const seed: ChatMessage[] = [
  { author: "partner", key: "seed-p1", text: "こんにちは！今日なにしてた？", sentAt: 0 },
  {
    author: "own",
    key: "seed-o1",
    clientMsgId: "seed-o1",
    text: "散歩してたよ〜 天気よかった☀️",
    status: "sent",
    sentAt: 0,
  },
  {
    author: "partner",
    key: "seed-p2",
    text: "いいね！最近見つけたお店のリンク貼っとくね https://example.com/shops/tokyo/shibuya/cafe-with-a-very-long-name-and-path?ref=chatpop-preview-very-long-query-string",
    sentAt: 0,
  },
  {
    author: "own",
    key: "seed-o2",
    clientMsgId: "seed-o2",
    text: "ありがとう！\n今度行ってみる。HTML は <b>そのまま文字</b> で表示されるよ",
    status: "sent",
    sentAt: 0,
  },
  {
    author: "partner",
    key: "seed-p3",
    text: "ながーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーーい単語も折り返されるかテスト",
    sentAt: 0,
  },
  {
    author: "own",
    key: "seed-o3",
    clientMsgId: "seed-o3",
    text: "連投しすぎたかも",
    status: "failed",
    failure: "rate_limited",
    canRetry: false,
    retryAt: Date.now() + 10 * 60_000,
  },
  {
    author: "own",
    key: "seed-o4",
    clientMsgId: "seed-o4",
    text: "一時的なエラーのメッセージ",
    status: "failed",
    failure: "error",
    canRetry: true,
  },
  {
    author: "own",
    key: "seed-o5",
    clientMsgId: "seed-o5",
    text: "送信中の表示",
    status: "sending",
  },
];

const replies = ["わかる〜！", "それ気になる😳", "へえ、おもしろいね", "もっと聞かせて！"];

function ChatDemo() {
  const receiveRef = useRef<(event: ChatServerEvent) => void>(() => {});
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };
  const replyIndex = useRef(0);

  const mockServer = (event: ClientEvent) => {
    if (event.type !== "chat.send") return;
    const receive = receiveRef.current;
    const { clientMsgId, text } = event;
    const reject = (code: "internal_error" | "stale_match") =>
      later(500, () =>
        receive({ v: PROTOCOL_VERSION, type: "error", code, fatal: false, clientMsgId }),
      );
    const command = text.split(/\s/, 1)[0];
    if (command === "/stamp") {
      const country = (text.split(/\s+/)[1] ?? "FR").toUpperCase();
      later(300, () => addStamp(`p1.${country}.${Date.now()}.${"0".repeat(43)}`));
    }
    if (command === "/fail") return reject("internal_error");
    if (command === "/end") return reject("stale_match");
    if (command === "/rate") {
      later(500, () =>
        receive({
          v: PROTOCOL_VERSION,
          type: "error",
          code: "rate_limited",
          fatal: false,
          clientMsgId,
          retryAfterMs: 5_000,
        }),
      );
      return;
    }
    later(400, () =>
      receive({
        v: PROTOCOL_VERSION,
        type: "chat.ack",
        matchId: MATCH_ID,
        clientMsgId,
        sentAt: Date.now(),
      }),
    );
    later(900, () =>
      receive({ v: PROTOCOL_VERSION, type: "chat.typing", matchId: MATCH_ID, typing: true }),
    );
    later(2_200, () => {
      const reply = replies[replyIndex.current++ % replies.length] ?? "";
      receive({
        v: PROTOCOL_VERSION,
        type: "chat.message",
        matchId: MATCH_ID,
        text: reply,
        sentAt: Date.now(),
      });
    });
  };

  const chat = useChatController({ matchId: MATCH_ID, send: mockServer, initialMessages: seed });
  receiveRef.current = chat.receive;

  // Show the partner typing indicator in the seeded state (refreshed before the TTL ends).
  useEffect(() => {
    const typing = () =>
      receiveRef.current({
        v: PROTOCOL_VERSION,
        type: "chat.typing",
        matchId: MATCH_ID,
        typing: true,
      });
    typing();
    const first = setTimeout(typing, 4_000);
    const pending = timers.current;
    return () => {
      clearTimeout(first);
      for (const t of pending) clearTimeout(t);
    };
  }, []);

  return (
    <ChatPage
      messages={chat.state.messages}
      partnerTyping={chat.state.partnerTyping}
      onSend={chat.sendMessage}
      onRetry={chat.retry}
      onTyping={chat.setTyping}
      onLeave={chat.leave}
      onNext={() => {}}
      onBlock={() => {}}
      onReport={() => {}}
    />
  );
}
