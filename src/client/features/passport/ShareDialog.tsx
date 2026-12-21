import { Download, Link2, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BRANDING } from "../../../config/branding";
import type { CountryCode } from "../../../shared/geo";
import { Button, Dialog } from "../../components";
import { useCopy } from "../../i18n/locale";
import { serviceShareUrl } from "../share/payload";
import { PASSPORT_COPY } from "./copy";
import { canvasToPng, drawShareImage } from "./shareImage";

/** Test seams: the browser APIs the dialog uses (Web Share, clipboard, download). */
export interface ShareEnvironment {
  canShareFiles: (file: File) => boolean;
  share: (data: ShareData) => Promise<void>;
  copyText: (text: string) => Promise<void>;
  download: (blob: Blob, fileName: string) => void;
  /** The service URL shared and drawn on the image. */
  url: string;
}

/**
 * The browser's share APIs. The link is the service URL, the same as the top page's share (CLEAN-10):
 * `BRANDING.siteUrl` when set, the page's own origin only as a fallback, so a visit through another host
 * (e.g. the workers.dev address) never shares or prints that host.
 */
export function browserShareEnvironment(
  siteUrl: string | null = BRANDING.siteUrl,
  origin: string = window.location.origin,
): ShareEnvironment {
  return {
    canShareFiles: (file) =>
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] }),
    share: (data) => navigator.share(data),
    copyText: (text) => navigator.clipboard.writeText(text),
    download: (blob, fileName) => {
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = fileName;
      link.rel = "noopener";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    },
    url: serviceShareUrl(siteUrl, origin),
  };
}

/**
 * Share the Passport as an image (plan §10). The image is drawn on open and kept on the device; it is
 * shared with the system share sheet where files can be shared, otherwise saved, and the link copied.
 * Nothing happens without a button press.
 */
export function ShareDialog({
  open,
  onClose,
  title,
  countries,
  environment,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  countries: readonly CountryCode[];
  environment?: ShareEnvironment | undefined;
}) {
  const copy = useCopy(PASSPORT_COPY);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const env = useRef<ShareEnvironment | null>(null);
  env.current ??= environment ?? browserShareEnvironment();
  const host = env.current.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const fileName = `${copy.fileName}.png`;

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setMessage("");
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    void drawShareImage(element, {
      title,
      count: countries.length,
      countText: copy.imageCountText,
      countries,
      tagline: copy.tagline,
      url: host,
    })
      .then(() => canvasToPng(element))
      .then((blob) => {
        if (!cancelled && blob) setFile(new File([blob], fileName, { type: "image/png" }));
      });
    return () => {
      cancelled = true;
    };
  }, [open, title, countries, copy, host, fileName]);

  const shareFiles = file !== null && env.current.canShareFiles(file);

  const share = async () => {
    if (!file) return;
    try {
      await env.current?.share({ files: [file], title: copy.entry, text: copy.tagline });
    } catch (error) {
      // The user closing the share sheet is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setMessage(copy.shareFailed);
      }
    }
  };

  const copyLink = async () => {
    try {
      await env.current?.copyText(env.current.url);
      setMessage(copy.linkCopied);
    } catch {
      setMessage(copy.copyFailed);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.shareTitle}
      description={copy.shareDescription}
      actions={
        <Button variant="secondary" onClick={onClose}>
          {copy.close}
        </Button>
      }
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={copy.imageAlt(title, countries.length)}
        className="aspect-square w-full max-w-[22rem] rounded-control border border-border"
      />
      {shareFiles ? (
        <Button block onClick={() => void share()} disabled={!file}>
          <Share2 aria-hidden="true" className="size-5" />
          {copy.shareButton}
        </Button>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button disabled={!file} onClick={() => file && env.current?.download(file, fileName)}>
            <Download aria-hidden="true" className="size-5" />
            {copy.saveImage}
          </Button>
          <Button variant="secondary" onClick={() => void copyLink()}>
            <Link2 aria-hidden="true" className="size-5" />
            {copy.copyLink}
          </Button>
        </div>
      )}
      <p role="status" className="text-body text-text empty:hidden">
        {message}
      </p>
    </Dialog>
  );
}
