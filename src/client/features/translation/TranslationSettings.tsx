import { Languages } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button, Dialog } from "../../components";
import { LOCALE_NAMES, useCopy, useLocale } from "../../i18n/locale";
import { Switch } from "../passport/ui";
import { TRANSLATION_COPY } from "./copy";
import {
  readTranslationSettings,
  setTranslationSettings,
  subscribeTranslationSettings,
} from "./settings";

/** The translation switches, for both the top page's dialog and the chat menu. */
export function useTranslationSettings() {
  return useSyncExternalStore(
    subscribeTranslationSettings,
    readTranslationSettings,
    readTranslationSettings,
  );
}

/**
 * "Translation" on the top page (TRANS-02): a quiet row under the start action that opens the two switches,
 * both off by default. The sender's applies from the next chat; the receiver's at once.
 */
export function TranslationSettings() {
  const copy = useCopy(TRANSLATION_COPY);
  const { locale } = useLocale();
  const { allow, receive } = useTranslationSettings();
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
          <Languages className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-display text-lead font-extrabold text-primary">{copy.title}</span>
          <span className="text-body text-muted [word-break:auto-phrase]">
            {copy.state(allow, receive)}
          </span>
        </span>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={copy.title}
        description={copy.description}
        actions={
          <Button variant="secondary" onClick={() => setOpen(false)}>
            {copy.close}
          </Button>
        }
      >
        <Switch
          checked={receive}
          label={copy.receiveLabel}
          hint={copy.receiveHint(LOCALE_NAMES[locale])}
          onChange={(checked) => setTranslationSettings({ receive: checked })}
        />
        <Switch
          checked={allow}
          label={copy.allowLabel}
          hint={copy.allowHint}
          onChange={(checked) => setTranslationSettings({ allow: checked })}
        />
      </Dialog>
    </>
  );
}
