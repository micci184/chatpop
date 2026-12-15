import { Stamp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CountryCode } from "../../../shared/geo";
import { useCopy, useLocale } from "../../i18n/locale";
import { Flag } from "../profile/Flag";
import { regionLabel } from "../profile/labels";
import { PASSPORT_CHAT_COPY } from "./chatCopy";
import { usePassport } from "./usePassport";

/** How long the notice stays on screen. */
export const STAMP_TOAST_MS = 5000;

/**
 * "New stamp" notice in the chat (PASS-04, plan §9.1): shown when a country is collected while this chat
 * screen is open, laid over the top edge of the messages, under the header. It is not a link, takes no
 * focus, does not move the layout or the scroll position, ignores the pointer (nothing under it is
 * blocked) and leaves by itself. It neither slides nor fades, so reduced motion needs no other variant.
 * Its text sits in a polite live region, so screen readers hear it once.
 */
export function StampToast() {
  const copy = useCopy(PASSPORT_CHAT_COPY);
  const { locale } = useLocale();
  const { unseen } = usePassport();
  // Countries already new before this chat opened are not announced again.
  const known = useRef<Set<CountryCode> | null>(null);
  known.current ??= new Set(unseen);
  const [shown, setShown] = useState<CountryCode | null>(null);

  useEffect(() => {
    const fresh = unseen.filter((country) => !known.current?.has(country));
    if (fresh.length === 0) return;
    for (const country of fresh) known.current?.add(country);
    setShown(fresh[fresh.length - 1] ?? null);
  }, [unseen]);

  useEffect(() => {
    if (shown === null) return;
    const timer = setTimeout(() => setShown(null), STAMP_TOAST_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const name = shown === null ? "" : regionLabel(shown, locale);
  return (
    <div className="pointer-events-none relative h-0">
      <div role="status" className="absolute inset-x-0 top-2 z-10 flex justify-center px-5">
        {shown !== null && (
          <p className="inline-flex max-w-full items-center gap-2 rounded-pill border border-border bg-surface px-3 py-1 text-body text-text">
            <Stamp aria-hidden="true" className="size-4 shrink-0" />
            <span className="sr-only">{copy.toast(name)}</span>
            <span aria-hidden="true" className="min-w-0 truncate">
              {copy.toastLabel}
            </span>
            <Flag region={shown} locale={locale} decorative />
            <span aria-hidden="true" className="min-w-0 truncate font-bold">
              {name}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
