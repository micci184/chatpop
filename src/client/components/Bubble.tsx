import { type Localized, useCopy } from "../i18n/locale";
import { cx } from "../lib/cx";

export type BubbleAuthor = "own" | "partner";

export interface BubbleProps {
  author: BubbleAuthor;
  /** Message body. Rendered strictly as plain text; HTML is never interpreted. */
  text: string;
  className?: string;
}

export const AUTHOR_LABEL: Localized<Record<BubbleAuthor, string>> = {
  ja: { own: "あなた", partner: "相手" },
  en: { own: "You", partner: "Them" },
  ko: { own: "나", partner: "상대" },
  "zh-Hans": { own: "你", partner: "对方" },
  "zh-Hant": { own: "你", partner: "對方" },
  es: { own: "Tú", partner: "La otra persona" },
  fr: { own: "Vous", partner: "L’autre personne" },
  th: { own: "คุณ", partner: "คู่สนทนา" },
};

/**
 * One chat message. Own messages are Acid Green on the right, partner messages grey on the
 * left; the author is also announced in text so color and position are not the only cue.
 */
export function Bubble({ author, text, className }: BubbleProps) {
  const own = author === "own";
  const authorLabel = useCopy(AUTHOR_LABEL);
  return (
    <div className={cx("flex w-full", own ? "justify-end" : "justify-start", className)}>
      <p
        className={cx(
          "max-w-[78%] rounded-bubble px-5 py-3.5 text-body font-medium whitespace-pre-wrap [overflow-wrap:anywhere] [word-break:auto-phrase]",
          // Fully rounded, no tail, as in docs/ui-reference.png; side and the hidden label tell who wrote it.
          own ? "bg-brand text-on-brand" : "bg-accent text-text",
        )}
      >
        <span className="sr-only">{authorLabel[author]}: </span>
        {/* Isolated, content-directed text (protocol §3): bidi characters cannot leak into the UI. */}
        <span dir="auto" className="block [unicode-bidi:plaintext]">
          {text}
        </span>
      </p>
    </div>
  );
}
