import { Lightbulb, Shuffle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components";
import { useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { nextIdeaIndex, TOPIC_IDEA_COPY, TOPIC_IDEAS } from "./ideas";

export interface TopicIdeasProps {
  /** "Use": put the idea into the (empty) composer. Never sends. */
  onUse: (text: string) => void;
  /** Escape or "Use": focus goes back to the composer. */
  returnFocus: () => void;
}

/**
 * ICEBREAK-01: the light-bulb button inside the composer pill and the card it opens above the composer.
 * The composer shows it only while its draft is empty, so it never narrows a draft and "Use" never overwrites
 * one. The card floats over the conversation (nothing below it moves) and closes with Escape, an outside tap,
 * Tab out or "Use". Pointer presses keep focus in the composer, so the soft keyboard stays as it was; opened
 * from the keyboard, focus moves into the card. No network request: the ideas are static copy.
 */
export function TopicIdeas({ onUse, returnFocus }: TopicIdeasProps) {
  const { locale } = useLocale();
  const copy = TOPIC_IDEA_COPY[locale];
  const [index, setIndex] = useState<number | null>(null);
  const open = index !== null;
  const cardId = useId();
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLFieldSetElement>(null);
  const lastIndex = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (target: EventTarget | null) =>
      target instanceof Node &&
      !cardRef.current?.contains(target) &&
      !triggerRef.current?.contains(target);
    const onPointerDown = (event: PointerEvent) => {
      if (outside(event.target)) setIndex(null);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (outside(event.target)) setIndex(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIndex(null);
      returnFocus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, returnFocus]);

  const show = (next: number) => {
    lastIndex.current = next;
    setIndex(next);
  };
  const idea = index === null ? "" : (TOPIC_IDEAS[locale][index] ?? "");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={copy.title}
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        onPointerDown={(event) => event.preventDefault()}
        onClick={(event) => {
          if (open) {
            setIndex(null);
            return;
          }
          show(nextIdeaIndex(lastIndex.current));
          // Opened from the keyboard (no pointer): move focus into the card.
          if (event.detail === 0) {
            requestAnimationFrame(() => cardRef.current?.querySelector("button")?.focus());
          }
        }}
        className={cx(
          "tap-target grid shrink-0 cursor-pointer place-items-center self-end rounded-pill text-primary",
          "transition-colors ease-standard duration-fast hover:bg-accent",
          open && "bg-accent",
        )}
      >
        <Lightbulb aria-hidden="true" focusable="false" className="size-6" strokeWidth={2} />
      </button>
      {/* Mounted only while open: the idea line is a live region (a shuffled idea is read out), and a closed
          card adds none to the chat screen. */}
      {open && (
        <fieldset
          ref={cardRef}
          id={cardId}
          aria-labelledby={titleId}
          className="absolute right-5 bottom-full left-5 z-20 mb-2 flex min-w-0 flex-col gap-3 rounded-card bg-surface p-4 shadow-raised"
        >
          <p id={titleId} className="text-body font-bold text-muted">
            {copy.title}
          </p>
          <p
            aria-live="polite"
            className="text-lead font-bold text-text [word-break:auto-phrase]"
            data-topic-idea
          >
            {idea}
          </p>
          <p className="text-body text-muted [word-break:auto-phrase]">{copy.hint}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              shape="rounded"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => show(nextIdeaIndex(lastIndex.current))}
            >
              <Shuffle aria-hidden="true" focusable="false" className="size-4" strokeWidth={2.5} />
              {copy.shuffle}
            </Button>
            <Button
              shape="rounded"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                setIndex(null);
                onUse(idea);
                returnFocus();
              }}
            >
              {copy.use}
            </Button>
          </div>
        </fieldset>
      )}
    </>
  );
}
