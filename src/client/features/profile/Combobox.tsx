import { Check, ChevronDown, X } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cx } from "../../lib/cx";
import { type SearchItem, type SearchName, searchItems } from "./search";

/**
 * Editable combobox with list autocomplete (UI-09, WAI-ARIA APG pattern) for the country / region and
 * subdivision fields. Only values of `items` can be chosen: the typed text filters the list and is
 * discarded when the field loses focus, so free text is never submitted.
 *
 * Keyboard: ↓ / ↑ open the list and move, Alt+↓ opens it, Enter chooses the active option (or the first
 * match), Escape closes the list and a second Escape clears the field, Tab moves on without choosing.
 * Focus stays in the input (`aria-activedescendant`). An IME's Enter never chooses.
 */
export interface ComboboxCopy {
  /** Accessible name of the clear button. */
  readonly clear: string;
  /** Announced when typing settles; `{count}` is replaced by the number of matches. */
  readonly resultCount: string;
  readonly noResults: string;
}

export interface ComboboxProps<T extends string> {
  label: string;
  value: T | "";
  items: readonly SearchItem<T>[];
  onChange: (value: T | "") => void;
  /** The "not set" option at the top of the list, and the placeholder while nothing is chosen. */
  unsetLabel: string;
  /** Shown instead of `unsetLabel` while the field cannot be used; says why. */
  disabledReason?: string | undefined;
  disabled?: boolean | undefined;
  /** A decorative image before an option and the chosen value (the flag); the text names it. */
  icon?: ((value: T) => ReactNode) | undefined;
  copy: ComboboxCopy;
  className?: string | undefined;
}

interface Row<T extends string> {
  readonly value: T | "";
  readonly label: string;
  readonly hint?: SearchName | undefined;
}

/** Settle time before the number of matches is announced: never once per keystroke. */
const ANNOUNCE_DELAY_MS = 700;
/** The open list never gets shorter than about three rows, nor taller than this. */
const LIST_MIN_PX = 132;
const LIST_MAX_PX = 320;
/** Room wanted below the field when the list opens: about five rows. */
const LIST_ROOM_PX = 240;

export function Combobox<T extends string>({
  label,
  value,
  items,
  onChange,
  unsetLabel,
  disabledReason,
  disabled,
  icon,
  copy,
  className,
}: ComboboxProps<T>) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  /** The text being typed; `null` while the field shows the chosen value. */
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [announcement, setAnnouncement] = useState("");
  const [maxHeight, setMaxHeight] = useState(LIST_MAX_PX);

  const selected = value === "" ? undefined : items.find((item) => item.value === value);
  const searching = query !== null && query.trim() !== "";
  const rows = useMemo<Row<T>[]>(() => {
    if (!searching) {
      return [
        { value: "", label: unsetLabel },
        ...items.map((item) => ({ value: item.value, label: item.label })),
      ];
    }
    return searchItems(items, query ?? "").map(({ item, hint }) => ({
      value: item.value,
      label: item.label,
      hint,
    }));
  }, [items, query, searching, unsetLabel]);

  /** The listbox exists only while open and not empty (an empty listbox is invalid ARIA). */
  const listShown = open && rows.length > 0;
  const close = () => {
    setOpen(false);
    setActive(-1);
    setQuery(null);
  };
  const choose = (row: Row<T> | undefined) => {
    close();
    if (!row) return;
    onChange(row.value);
    setAnnouncement(row.label);
  };
  const openList = (at: "selected" | "first" | "last" | "none") => {
    setOpen(true);
    const index = rows.findIndex((row) => row.value === value);
    setActive(
      at === "none"
        ? -1
        : at === "selected" && index >= 0
          ? index
          : at === "last"
            ? rows.length - 1
            : 0,
    );
  };

  // The number of matches, once typing settles (polite, never per keystroke).
  useEffect(() => {
    if (!open || !searching) return;
    const timer = setTimeout(() => {
      setAnnouncement(
        rows.length === 0
          ? copy.noResults
          : copy.resultCount.replace("{count}", String(rows.length)),
      );
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [open, searching, rows.length, copy]);

  // Keep the active option in view while moving with the keyboard.
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, id]);

  // The list fits between the field and the bottom of what is visible, above a soft keyboard.
  useLayoutEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const update = () => {
      const field = inputRef.current?.getBoundingClientRect();
      if (!field) return;
      const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      setMaxHeight(Math.max(LIST_MIN_PX, Math.min(LIST_MAX_PX, bottom - field.bottom - 12)));
    };
    // Too little room below the field (a short screen, a soft keyboard): scroll the page once so a
    // useful part of the list is visible, then size the list to what is left.
    const field = inputRef.current?.getBoundingClientRect();
    if (field) {
      const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const missing = LIST_ROOM_PX - (bottom - field.bottom);
      if (missing > 0) window.scrollBy({ top: Math.min(missing, field.top - 8) });
    }
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // An IME owns every key while composing (see Composer: Safari reports `keyCode` 229 instead).
    if (event.nativeEvent.isComposing || event.keyCode === 229 || composing.current) return;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) openList(event.altKey ? "none" : searching ? "first" : "selected");
        else if (!event.altKey) setActive((index) => Math.min(index + 1, rows.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        if (!open) openList(searching ? "last" : "selected");
        else setActive((index) => Math.max(index - 1, 0));
        break;
      case "Enter":
        if (!open) return; // the form's own Enter (submit)
        event.preventDefault();
        choose(active >= 0 ? rows[active] : searching ? rows[0] : undefined);
        break;
      case "Escape":
        if (open) {
          event.preventDefault();
          setOpen(false);
          setActive(-1);
        } else if (query !== null || value !== "") {
          event.preventDefault();
          setQuery(null);
          if (value !== "") choose({ value: "", label: unsetLabel });
        }
        break;
      case "Tab":
        close();
        break;
    }
  };

  const showIcon = query === null && selected !== undefined && icon !== undefined;
  const chosenIcon = showIcon && selected ? icon?.(selected.value) : null;

  return (
    <div className={cx("flex min-w-0 flex-1 flex-col gap-1", className)}>
      <label htmlFor={inputId} className="text-body font-bold text-text">
        {label}
      </label>
      <div className="relative">
        {chosenIcon && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 flex -translate-y-1/2"
          >
            {chosenIcon}
          </span>
        )}
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={listShown}
          aria-controls={listShown ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          value={query ?? selected?.label ?? ""}
          placeholder={disabled ? disabledReason : unsetLabel}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          // The chosen name is selected on focus, so typing replaces it instead of appending to it.
          onFocus={(event) => event.currentTarget.select()}
          onClick={() => {
            if (!open) openList("selected");
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          className={cx(
            "min-h-(--tap-target) w-full rounded-[0.5rem] border border-border bg-surface pr-18 text-body text-text",
            "transition-colors ease-standard duration-fast placeholder:text-muted",
            "focus-visible:border-primary focus-visible:outline-offset-0",
            "disabled:cursor-not-allowed disabled:bg-background disabled:text-muted",
            chosenIcon ? "pl-10" : "pl-3",
          )}
        />
        <div className="absolute inset-y-0 right-1 flex items-center">
          {value !== "" && !disabled && (
            <button
              type="button"
              aria-label={copy.clear}
              // Keeps focus in the field: the click clears without a blur in between.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                choose({ value: "", label: unsetLabel });
                inputRef.current?.focus();
              }}
              className="tap-target inline-flex size-9 items-center justify-center rounded-pill text-muted hover:bg-accent hover:text-text"
            >
              <X aria-hidden="true" focusable="false" className="size-4" />
            </button>
          )}
          <ChevronDown
            aria-hidden="true"
            focusable="false"
            className={cx(
              "pointer-events-none mr-2 size-4 shrink-0",
              disabled ? "text-muted" : "text-text",
            )}
          />
        </div>
        {listShown && (
          <div
            id={listId}
            role="listbox"
            aria-label={label}
            style={{ maxHeight }}
            className="absolute inset-x-0 top-full z-20 mt-1 overflow-y-auto overscroll-contain rounded-[0.5rem] border border-border bg-surface py-1"
          >
            {rows.map((row, index) => {
              const isValue = row.value === value;
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard is handled by the combobox input (aria-activedescendant, APG).
                <div
                  key={row.value || "unset"}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  // Reachable by the input's arrow keys, never a Tab stop (APG); pointer-down keeps focus there.
                  tabIndex={-1}
                  onPointerDown={(event) => event.preventDefault()}
                  onPointerMove={() => setActive(index)}
                  onClick={() => choose(row)}
                  className={cx(
                    "flex min-h-(--tap-target) cursor-pointer items-center gap-2 px-3 text-body text-text",
                    index === active && "bg-accent",
                    isValue && "font-bold",
                  )}
                >
                  <span className="flex w-4 shrink-0 justify-center" aria-hidden="true">
                    {isValue && <Check focusable="false" className="size-4" />}
                  </span>
                  {row.value !== "" && icon?.(row.value)}
                  <span className="min-w-0 flex-1 truncate">{row.label}</span>
                  {row.hint && (
                    <span
                      aria-hidden="true"
                      lang={row.hint.lang}
                      className="max-w-[45%] shrink-0 truncate text-body text-muted"
                    >
                      {row.hint.text}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {open && !listShown && (
          // No match: a plain note, not an empty listbox (the count is announced politely).
          <p className="absolute inset-x-0 top-full z-20 mt-1 rounded-[0.5rem] border border-border bg-surface px-3 py-2 text-body text-muted">
            {copy.noResults}
          </p>
        )}
      </div>
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}
