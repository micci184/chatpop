import { cx } from "../lib/cx";

export type BubbleAuthor = "own" | "partner";

export interface BubbleProps {
  author: BubbleAuthor;
  /** Message body. Rendered strictly as plain text; HTML is never interpreted. */
  text: string;
  className?: string;
}

const authorLabel: Record<BubbleAuthor, string> = {
  own: "あなた",
  partner: "相手",
};

/**
 * One chat message. Own messages are purple on the right, partner messages light purple on the
 * left; the author is also announced in text so color and position are not the only cue.
 */
export function Bubble({ author, text, className }: BubbleProps) {
  const own = author === "own";
  return (
    <div className={cx("flex w-full", own ? "justify-end" : "justify-start", className)}>
      <p
        className={cx(
          "max-w-[80%] rounded-bubble px-4 py-3 text-body whitespace-pre-wrap [overflow-wrap:anywhere]",
          own
            ? "rounded-br-bubble-tail bg-primary text-on-primary"
            : "rounded-bl-bubble-tail bg-accent text-text",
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
