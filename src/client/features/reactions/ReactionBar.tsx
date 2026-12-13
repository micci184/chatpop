import { useId, useSyncExternalStore } from "react";
import { REACTIONS } from "../../../shared/schemas/common";
import { useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { REACTION_COPY } from "./copy";
import { ReactionIcon } from "./icons";
import type { ReactionStore } from "./store";

/**
 * Five round reaction buttons above the composer (plan §3). They never take focus from the
 * composer on pointer down (the soft keyboard stays open); keyboard focus works normally. While the
 * limit applies they stay focusable but inert (`aria-disabled`), with a short visible reason on its
 * own line below them: five buttons leave no room beside them at 320 px, and above them it would sit
 * under the tooltips. Both lines have a fixed height, so the reason never moves the layout.
 */
export function ReactionBar({ store }: { store: ReactionStore }) {
  const { waiting } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { locale } = useLocale();
  const copy = REACTION_COPY[locale];
  const reasonId = useId();

  return (
    <fieldset className="flex min-w-0 shrink-0 flex-col bg-surface px-5 pt-2">
      <legend className="sr-only">{copy.group}</legend>
      {/* Centred over the composer, like the notice and system lines of the conversation. */}
      <div className="flex h-13 items-center justify-center gap-2 sm:gap-3">
        {REACTIONS.map((reaction) => {
          const name = copy.names[reaction];
          return (
            <span key={reaction} className="group relative">
              <button
                type="button"
                // Where an own reaction rises from (ReactionOverlay).
                data-reaction-button={reaction}
                aria-label={copy.send(name)}
                aria-disabled={waiting || undefined}
                aria-describedby={waiting ? reasonId : undefined}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (!waiting) store.react(reaction);
                }}
                className={cx(
                  "tap-target grid size-11 cursor-pointer sm:size-12 place-items-center rounded-pill bg-accent text-primary",
                  "transition-[background-color,color,transform] ease-standard duration-fast",
                  waiting
                    ? "cursor-not-allowed opacity-50"
                    : "hover:bg-brand hover:text-on-brand active:bg-brand active:text-on-brand motion-safe:active:scale-95",
                )}
              >
                <ReactionIcon reaction={reaction} />
              </button>
              {/* A plain tooltip for pointer and keyboard users; the button's name is its aria-label. */}
              <span
                aria-hidden="true"
                className={cx(
                  "pointer-events-none absolute bottom-full left-1/2 mb-1 hidden -translate-x-1/2 whitespace-nowrap",
                  "rounded-control border border-border bg-surface px-2 py-1 text-body text-text shadow-raised",
                  "group-has-focus-visible:block [@media(hover:hover)]:group-hover:block",
                )}
              >
                {name}
              </span>
            </span>
          );
        })}
      </div>
      <p id={reasonId} className="h-6 min-w-0 truncate text-center text-body text-muted leading-6">
        {waiting ? copy.wait : ""}
      </p>
    </fieldset>
  );
}
