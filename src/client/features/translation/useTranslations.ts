import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../i18n/locale";
import type { ChatMessage } from "../chat/chatState";
import { detectLanguage } from "./detect";
import {
  browserTranslationEnvironment,
  type TranslationEnvironment,
  translateMessage,
} from "./translator";

/** What is known about one partner message's translation, by message key. */
export type MessageTranslation =
  | { readonly status: "pending" }
  | { readonly status: "done"; readonly text: string }
  | { readonly status: "failed" };

/**
 * Translations of the partner's messages while `enabled` (both people agreed, TRANS-02). They are kept beside
 * the messages, by message key, never in them: the conversation, its order and sending do not change, and a
 * translation never makes a new message. Messages are translated one at a time, in order; a message already
 * in the reader's language or of unclear language gets no entry. Turning translation off hides them; changing
 * the display language starts over. Nothing is stored.
 */
export function useTranslations(
  messages: readonly ChatMessage[],
  enabled: boolean,
  target: Locale,
  environment?: TranslationEnvironment,
): ReadonlyMap<string, MessageTranslation> {
  const [translations, setTranslations] = useState<ReadonlyMap<string, MessageTranslation>>(
    () => new Map(),
  );
  const env = useRef<TranslationEnvironment | null>(null);
  env.current ??= environment ?? browserTranslationEnvironment();
  /** Keys already handled for `target`. */
  const handled = useRef(new Set<string>());
  const handledTarget = useRef(target);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (handledTarget.current !== target) {
      handledTarget.current = target;
      handled.current = new Set();
      setTranslations(new Map());
    }
    if (!enabled) return;
    for (const message of messages) {
      if (message.author !== "partner" || handled.current.has(message.key)) continue;
      handled.current.add(message.key);
      // A message in the reader's language, or one whose language is not clear (a short "ok", emoji), is left
      // alone at once, without a "translating" note.
      const guess = detectLanguage(message.text);
      if (guess === null || guess === target) continue;
      const { key, text } = message;
      const set = (value: MessageTranslation | null) => {
        if (!alive.current || handledTarget.current !== target) return;
        setTranslations((previous) => {
          const next = new Map(previous);
          if (value === null) next.delete(key);
          else next.set(key, value);
          return next;
        });
      };
      queue.current = queue.current.then(async () => {
        if (!alive.current || handledTarget.current !== target) return;
        set({ status: "pending" });
        const outcome = await translateMessage(text, target, env.current as TranslationEnvironment);
        if (outcome.kind === "translated") set({ status: "done", text: outcome.text });
        else if (outcome.kind === "failed") set({ status: "failed" });
        else set(null);
      });
    }
  }, [messages, enabled, target]);

  return enabled ? translations : EMPTY;
}

const EMPTY: ReadonlyMap<string, MessageTranslation> = new Map();
