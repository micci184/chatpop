import { useId, useSyncExternalStore } from "react";
import { REACTIONS } from "../../../shared/schemas/common";
import { useLocale } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { REACTION_COPY } from "./copy";
import { ReactionIcon } from "./icons";
import type { ReactionStore } from "./store";

/**
 * Three round reaction buttons above the composer (plan §3). They never take focus from the
 * composer on pointer down (the soft keyboard stays open); keyboard focus works normally. While the
 * limit applies they stay focusable but inert (`aria-disabled`), with a short visible reason. The
 * row has a fixed height, so the reason appearing never moves the layout.
 */
export function ReactionBar({ store }: { store: ReactionStore }) {
  const { waiting } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { locale } = useLocale();
  const copy = REACTION_COPY[locale];
  const reasonId = useId();

  return (
    <fieldset className="flex h-14 min-w-0 shrink-0 items-center gap-3 bg-surface px-5 pt-2">
      <legend className="sr-only">{copy.group}</legend>
      {REACTIONS.map((reaction) => {
        const name = copy.names[reaction];
        return (
          <span key={reaction} className="group relative">
            <button
              type="button"
              aria-label={copy.send(name)}
              aria-disabled={waiting || undefined}
              aria-describedby={waiting ? reasonId : undefined}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                if (!waiting) store.react(reaction);
              }}
              className={cx(
                "tap-target grid size-12 cursor-pointer place-items-center rounded-pill bg-accent text-primary",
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
      <p id={reasonId} className="min-w-0 text-body text-muted leading-tight">
        {waiting ? copy.wait : ""}
      </p>
    </fieldset>
  );
}
