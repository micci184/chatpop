import { Share, Smartphone, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "../../components";
import { useCopy } from "../../i18n/locale";
import { INSTALL_COPY } from "./copy";
import { dismissInstall, installKind, promptInstall, subscribeInstall } from "./installPrompt";

/**
 * "Add to home screen" guidance under the top page's start form (PWA-01): a button where the browser
 * offers its install dialog (Chromium), the Share → Add to Home Screen steps on iPhone / iPad Safari, and
 * nothing elsewhere, when already installed or once dismissed. Never covers or moves the start action.
 */
export function InstallHint() {
  const copy = useCopy(INSTALL_COPY);
  const kind = useSyncExternalStore(subscribeInstall, installKind, () => "none" as const);
  if (kind === "none") return null;
  return (
    <div className="flex items-start gap-3 py-2">
      <span
        aria-hidden="true"
        className="grid size-11 shrink-0 place-items-center rounded-pill bg-accent text-primary"
      >
        <Smartphone className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
        <p className="font-display text-lead font-extrabold text-primary">{copy.title}</p>
        {kind === "prompt" ? (
          <p className="text-body text-muted [word-break:auto-phrase]">{copy.promptText}</p>
        ) : (
          <p className="text-body text-muted [word-break:auto-phrase]">
            {copy.iosBefore}{" "}
            <span className="inline-flex items-baseline gap-1 font-bold text-text">
              <Share aria-hidden="true" className="size-4 self-center" />
              {copy.iosShare}
            </span>{" "}
            {copy.iosAfter}
          </p>
        )}
        {kind === "prompt" && (
          <Button
            variant="secondary"
            className="mt-2 self-start"
            onClick={() => void promptInstall()}
          >
            {copy.install}
          </Button>
        )}
      </div>
      <button
        type="button"
        aria-label={copy.dismiss}
        onClick={dismissInstall}
        className="tap-target -mr-2 inline-grid size-11 shrink-0 cursor-pointer place-items-center rounded-pill text-muted transition-colors ease-standard duration-fast hover:bg-accent hover:text-primary"
      >
        <X aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}
