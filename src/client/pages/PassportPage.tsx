import {
  ArrowLeft,
  ChevronUp,
  CircleDashed,
  Cloud,
  CloudOff,
  Lock,
  RefreshCw,
  Settings,
  Share2,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { documentTitle } from "../../config/branding";
import { COUNTRY_CODES, type CountryCode, isCountryCode } from "../../shared/geo";
import { Button } from "../components";
import { type BackupResult, pullPassport } from "../features/passport/backup";
import { PASSPORT_COPY } from "../features/passport/copy";
import { ShareDialog, type ShareEnvironment } from "../features/passport/ShareDialog";
import { markStampsSeen, setPassportSettings } from "../features/passport/store";
import { iconLinkClass, PassportFrame, Switch, type SyncState } from "../features/passport/ui";
import { usePassport } from "../features/passport/usePassport";
import { Flag } from "../features/profile/Flag";
import { regionLabel, regionOptions } from "../features/profile/labels";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useCopy, useLocale } from "../i18n/locale";

export const PASSPORT_PATH = "/passport";
export const PASSPORT_SETTINGS_PATH = "/passport/settings";

/** Countries in display-language name order (the profile field's order, without "Other"). */
function orderedCountries(locale: Parameters<typeof regionOptions>[0]): CountryCode[] {
  return regionOptions(locale).filter(isCountryCode);
}

/** The backup state under the share button: an icon shape and words, never color alone. */
const BACKUP_ICON = { off: CloudOff, synced: Cloud, pending: RefreshCw, unavailable: CloudOff };

/**
 * The POP Passport (PASS-04, restyled in PASS-06; docs/pop-passport-plan.md §9.1): title, a large
 * collected count, the collected countries as lime tiles with a locked tile that opens the ones not
 * collected yet, the share button and the backup state. With nothing collected it explains Passport and
 * shows the two switches inline (no separate onboarding). Works without a session, a connection or a human
 * check; with a backup on it uploads what is queued and reads the backup once.
 */
export function PassportPage({ shareEnvironment }: { shareEnvironment?: ShareEnvironment }) {
  const copy = useCopy(PASSPORT_COPY);
  const { locale } = useLocale();
  const passport = usePassport();
  const [shareOpen, setShareOpen] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);
  const [lastSync, setLastSync] = useState<BackupResult | null>(null);
  const missingId = useId();
  // The countries new on opening keep their badge while the page is open; the store forgets them at once.
  const [newOnOpen] = useState(() => new Set(passport.unseen));
  useDocumentTitle(documentTitle(copy.entry));

  useEffect(() => {
    if (newOnOpen.size > 0) markStampsSeen([...newOnOpen]);
    void pullPassport().then(setLastSync);
  }, [newOnOpen]);

  const all = useMemo(() => orderedCountries(locale), [locale]);
  // Stable between renders: the share dialog redraws its image (and clears its message) when these change.
  const collected = useMemo(
    () => all.filter((c) => passport.stamps[c] !== undefined),
    [all, passport.stamps],
  );
  const missing = useMemo(
    () => all.filter((c) => passport.stamps[c] === undefined),
    [all, passport.stamps],
  );
  const title =
    passport.nickname === null ? copy.defaultTitle : copy.titleWithNickname(passport.nickname);
  const syncState: SyncState = !passport.backup.on
    ? "off"
    : lastSync && !lastSync.ok && lastSync.reason === "unavailable"
      ? "unavailable"
      : passport.backup.stampsPending || passport.backup.nicknamePending
        ? "pending"
        : "synced";
  const BackupIcon = BACKUP_ICON[syncState];
  const syncText = {
    off: copy.statusOff,
    synced: copy.statusSynced,
    pending: copy.statusPending,
    unavailable: copy.statusUnavailable,
  }[syncState];

  return (
    <PassportFrame>
      <header className="flex flex-col items-start gap-4">
        <nav className="-mx-2 -mb-2 flex w-[calc(100%+1rem)] items-center justify-between gap-4">
          <a href="/" className={iconLinkClass} aria-label={copy.backToTop}>
            <ArrowLeft aria-hidden="true" className="size-6" />
          </a>
          <a href={PASSPORT_SETTINGS_PATH} className={iconLinkClass} aria-label={copy.settingsLink}>
            <Settings aria-hidden="true" className="size-6" />
          </a>
        </nav>
        <h1
          tabIndex={-1}
          className="font-display text-display font-extrabold text-primary [overflow-wrap:anywhere] focus:outline-none"
        >
          {title}
        </h1>
      </header>

      <main className="flex flex-col gap-6">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-display text-[4.5rem] leading-none font-extrabold text-primary tabular-nums">
            {collected.length}
          </span>
          <span className="text-body font-bold text-muted">
            {copy.countSuffix(COUNTRY_CODES.length)}
          </span>
        </p>

        {collected.length === 0 && (
          <section className="flex flex-col gap-4">
            <p className="text-body text-text">{copy.intro}</p>
            <Switch
              checked={passport.collect}
              label={copy.collect}
              hint={copy.collectHint}
              onChange={(collect) => setPassportSettings({ collect })}
            />
            <Switch
              checked={passport.shareCountry}
              label={copy.shareCountry}
              hint={copy.shareCountryHint}
              onChange={(shareCountry) => setPassportSettings({ shareCountry })}
            />
            <p className="text-body text-muted">{copy.settingsNote}</p>
          </section>
        )}

        <section aria-labelledby="passport-collected" className="flex flex-col gap-3">
          <h2 id="passport-collected" className="sr-only">
            {copy.collected}
          </h2>
          <ul className="grid grid-cols-3 gap-2 @[30rem]:grid-cols-4">
            {collected.map((country) => (
              <li
                key={country}
                className="relative flex aspect-square min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-control bg-brand p-2 text-on-brand @[20rem]:gap-2"
              >
                <Flag
                  region={country}
                  locale={locale}
                  className="!h-7 !rounded-[4px] @[20rem]:!h-9"
                  decorative
                />
                <span className="line-clamp-2 text-center text-[0.8125rem] leading-tight font-bold [overflow-wrap:anywhere] [word-break:auto-phrase]">
                  {regionLabel(country, locale)}
                  {newOnOpen.has(country) && <span className="sr-only">{copy.newLabel}</span>}
                </span>
                {newOnOpen.has(country) && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 rounded-pill bg-primary px-1.5 text-[0.6875rem] leading-5 font-extrabold text-brand"
                  >
                    {copy.newBadge}
                  </span>
                )}
              </li>
            ))}
            {collected.length === 0 &&
              Array.from({ length: 5 }, (_, index) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholders that never reorder
                  key={index}
                  aria-hidden="true"
                  className="aspect-square rounded-control border-2 border-dashed border-border/50"
                />
              ))}
            <li className="aspect-square">
              <button
                type="button"
                aria-expanded={missingOpen}
                aria-controls={missingId}
                onClick={() => setMissingOpen((open) => !open)}
                className="tap-target flex size-full cursor-pointer flex-col items-center justify-center gap-1 rounded-control bg-accent p-2 text-muted transition-[filter] ease-standard duration-fast hover:brightness-95"
              >
                {missingOpen ? (
                  <ChevronUp aria-hidden="true" className="size-6" />
                ) : (
                  <Lock aria-hidden="true" className="size-6" />
                )}
                <span className="text-center text-[0.8125rem] font-bold">
                  {copy.remaining(missing.length)}
                </span>
                <span className="sr-only"> {copy.notCollected(missing.length)}</span>
              </button>
            </li>
          </ul>
        </section>

        <section
          id={missingId}
          hidden={!missingOpen}
          aria-label={copy.notCollected(missing.length)}
        >
          <ul className="grid grid-cols-2 gap-x-4 @lg:grid-cols-3">
            {missing.map((country) => (
              <li key={country} className="flex min-h-9 min-w-0 items-center gap-2 py-1 text-muted">
                <CircleDashed aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 [overflow-wrap:break-word] [word-break:auto-phrase]">
                  {regionLabel(country, locale)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {collected.length > 0 && (
          <div className="mt-2 flex flex-col items-center gap-3">
            {/* The one charcoal primary button (docs/design-guidelines.md): lime would sink into the lime tiles. */}
            <Button variant="inverse" size="lg" block onClick={() => setShareOpen(true)}>
              <Share2 aria-hidden="true" className="size-5" />
              {copy.share}
            </Button>
            <a
              href={PASSPORT_SETTINGS_PATH}
              className="tap-target inline-flex items-center gap-2 rounded-control px-2 text-body text-muted underline-offset-4 transition-colors ease-standard duration-fast hover:text-text hover:underline"
            >
              <BackupIcon aria-hidden="true" className="size-4 shrink-0" />
              {syncText}
            </a>
          </div>
        )}
      </main>

      <ShareDialog
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={title}
        countries={collected}
        environment={shareEnvironment}
      />
    </PassportFrame>
  );
}
