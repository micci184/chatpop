import { Palette } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";
import { Button, Dialog } from "../../components";
import { useCopy } from "../../i18n/locale";
import { cx } from "../../lib/cx";
import { THEME_COPY } from "./copy";
import {
  readThemeChoice,
  setThemeChoice,
  subscribeTheme,
  THEME_CHOICES,
  type ThemeChoice,
} from "./preference";

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribeTheme, readThemeChoice, readThemeChoice);
}

/**
 * The theme picker (THEME-01): a labelled radio group, "Match this device" first, then every theme of
 * `THEME.themes`. A choice applies at once (no reload, the chat and its draft stay) and is kept on this device.
 */
export function ThemeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const copy = useCopy(THEME_COPY);
  const choice = useThemeChoice();
  const name = useId();
  const deviceHintId = useId();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.title}
      description={copy.description}
      actions={
        <Button variant="secondary" onClick={onClose}>
          {copy.close}
        </Button>
      }
    >
      <fieldset className="flex min-w-0 flex-col gap-1">
        <legend className="sr-only">{copy.title}</legend>
        {THEME_CHOICES.map((option) => (
          <div
            key={option}
            className={cx(
              "flex flex-col rounded-control transition-colors ease-standard duration-fast",
              "hover:bg-accent has-checked:bg-accent",
            )}
          >
            {/* The label holds the name only; the device hint describes the radio separately. */}
            <label className="tap-target flex cursor-pointer items-center gap-3 px-3 py-2.5">
              <input
                type="radio"
                name={name}
                value={option}
                checked={choice === option}
                aria-describedby={option === "device" ? deviceHintId : undefined}
                onChange={() => setThemeChoice(option)}
                className="size-5 shrink-0 cursor-pointer accent-primary"
              />
              <span className="text-body font-bold text-text">{copy.choices[option]}</span>
            </label>
            {option === "device" && (
              <p id={deviceHintId} className="-mt-2 pr-3 pb-2.5 pl-11 text-body text-muted">
                {copy.deviceHint}
              </p>
            )}
          </div>
        ))}
      </fieldset>
    </Dialog>
  );
}

/** "Theme" on the top page: a quiet row with the current choice that opens the picker. */
export function ThemeSettings() {
  const copy = useCopy(THEME_COPY);
  const choice = useThemeChoice();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap-target -mx-2 flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 text-left transition-colors ease-standard duration-fast hover:bg-accent"
      >
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-pill bg-accent text-primary"
        >
          <Palette className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-display text-lead font-extrabold text-primary [word-break:auto-phrase]">
            {copy.title}
          </span>
          <span className="text-body text-muted">{copy.choices[choice]}</span>
        </span>
      </button>
      <ThemeDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
