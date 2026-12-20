import { Link2, Share2 } from "lucide-react";
import { useRef, useState } from "react";
import { BRANDING } from "../../../config/branding";
import { Button, buttonClass, Dialog } from "../../components";
import { useCopy, useLocale } from "../../i18n/locale";
import { browserShareEnvironment } from "../passport/ShareDialog";
import { SHARE_COPY } from "./copy";
import { serviceSharePayload, xIntentUrl } from "./payload";

/** Test seams: the browser APIs sharing uses (the Passport dialog's Web Share and clipboard seams). */
export interface ServiceShareEnvironment {
  /** Whether the system share sheet (Web Share) can share a link here. */
  canShare: boolean;
  share: (data: ShareData) => Promise<void>;
  copyText: (text: string) => Promise<void>;
  /** The page's origin, used when `BRANDING.siteUrl` is not set. */
  origin: string;
}

export function browserServiceShareEnvironment(): ServiceShareEnvironment {
  const { share, copyText } = browserShareEnvironment();
  return {
    canShare:
      typeof navigator.share === "function" &&
      (typeof navigator.canShare !== "function" ||
        navigator.canShare({ url: `${window.location.origin}/` })),
    share,
    copyText,
    origin: window.location.origin,
  };
}

/**
 * "Share chatpop" on the top page (SHARE-01): a quiet row under the start action that opens a small sheet
 * with the system share sheet (where Web Share exists), a plain X intent link and copy link. Only the service
 * URL and the brand's text are shared; no SDK, tracking or request to anyone else.
 */
export function ShareService({ environment }: { environment?: ServiceShareEnvironment }) {
  const copy = useCopy(SHARE_COPY);
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const env = useRef<ServiceShareEnvironment | null>(null);
  env.current ??= environment ?? browserServiceShareEnvironment();
  const payload = serviceSharePayload(locale, env.current.origin);

  const share = async () => {
    setMessage("");
    try {
      await env.current?.share(payload);
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setMessage(copy.shareFailed);
      }
    }
  };

  const copyLink = async () => {
    setMessage("");
    try {
      await env.current?.copyText(payload.url);
      setMessage(copy.linkCopied);
    } catch {
      setMessage(copy.copyFailed);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMessage("");
          setOpen(true);
        }}
        className="tap-target -mx-2 flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 text-left transition-colors ease-standard duration-fast hover:bg-accent"
      >
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-pill bg-accent text-primary"
        >
          <Share2 className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-display text-lead font-extrabold text-primary">
            {copy.entry(BRANDING.name)}
          </span>
          <span className="text-body text-muted [word-break:auto-phrase]">{copy.entryText}</span>
        </span>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={copy.title(BRANDING.name)}
        description={copy.description}
        actions={
          <Button variant="secondary" onClick={() => setOpen(false)}>
            {copy.close}
          </Button>
        }
      >
        <p className="break-all rounded-control border border-border px-3 py-2 text-body text-text">
          {payload.url}
        </p>
        <div className="flex flex-col gap-3">
          {env.current.canShare && (
            <Button block onClick={() => void share()}>
              <Share2 aria-hidden="true" className="size-5" />
              {copy.share}
            </Button>
          )}
          <a
            href={xIntentUrl(payload)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: "secondary", block: true })}
          >
            {copy.postOnX}
            <span className="sr-only">{copy.newTab}</span>
          </a>
          <Button variant="secondary" block onClick={() => void copyLink()}>
            <Link2 aria-hidden="true" className="size-5" />
            {copy.copyLink}
          </Button>
        </div>
        <p role="status" className="text-body text-text empty:hidden">
          {message}
        </p>
      </Dialog>
    </>
  );
}
