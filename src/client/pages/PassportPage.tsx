import { ArrowLeft, Check, ChevronDown, CircleDashed, Settings, Share2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { documentTitle } from "../../config/branding";
import { COUNTRY_CODES, type CountryCode, isCountryCode } from "../../shared/geo";
import { Button } from "../components";
import { pullPassport } from "../features/passport/backup";
import { PASSPORT_COPY } from "../features/passport/copy";
import { ShareDialog, type ShareEnvironment } from "../features/passport/ShareDialog";
import { markStampsSeen, setPassportSettings } from "../features/passport/store";
import { headerLinkClass, PassportFrame, Switch } from "../features/passport/ui";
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

/**
 * The POP Passport (PASS-04, docs/pop-passport-plan.md §9.1): title, collected count, share, the
 * collected countries and, folded, the ones not collected yet. With nothing collected it explains
 * Passport and shows the two switches inline (no separate onboarding). Works without a session, a
 * connection or a human check; with a backup on it uploads what is queued and reads the backup once.
 */
export function PassportPage({ shareEnvironment }: { shareEnvironment?: ShareEnvironment }) {
  const copy = useCopy(PASSPORT_COPY);
  const { locale } = useLocale();
  const passport = usePassport();
  const [shareOpen, setShareOpen] = useState(false);
  // The countries new on opening keep their badge while the page is open; the store forgets them at once.
  const [newOnOpen] = useState(() => new Set(passport.unseen));
  useDocumentTitle(documentTitle(copy.entry));

  useEffect(() => {
    if (newOnOpen.size > 0) markStampsSeen([...newOnOpen]);
    void pullPassport();
  }, [newOnOpen]);

  const all = useMemo(() => orderedCountries(locale), [locale]);
  const collected = all.filter((c) => passport.stamps[c] !== undefined);
  const missing = all.filter((c) => passport.stamps[c] === undefined);
  const title =
    passport.nickname === null ? copy.defaultTitle : copy.titleWithNickname(passport.nickname);

  return (
    <PassportFrame>
      <header className="flex flex-col items-start gap-4">
        <nav className="flex w-full items-center justify-between gap-4">
          <a href="/" className={headerLinkClass}>
            <ArrowLeft aria-hidden="true" className="size-5 shrink-0" />
            {copy.backToTop}
          </a>
          <a href={PASSPORT_SETTINGS_PATH} className={headerLinkClass}>
            <Settings aria-hidden="true" className="size-5 shrink-0" />
            {copy.settingsLink}
          </a>
        </nav>
        <h1
          tabIndex={-1}
          className="font-display text-display font-extrabold text-primary [overflow-wrap:anywhere] focus:outline-none"
        >
          {title}
        </h1>
      </header>

      <main className="flex flex-col gap-8">
        <div className="flex flex-col items-start gap-4">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-[3rem] leading-none font-extrabold text-primary tabular-nums">
              {collected.length}
            </span>
            <span className="text-lead text-muted">{copy.countSuffix(COUNTRY_CODES.length)}</span>
          </p>
          {collected.length > 0 && (
            <Button variant="secondary" onClick={() => setShareOpen(true)}>
              <Share2 aria-hidden="true" className="size-5" />
              {copy.share}
            </Button>
          )}
        </div>

        {collected.length === 0 ? (
          <section className="flex flex-col gap-4">
            <p className="text-body text-text">{copy.intro}</p>
            <Switch
              checked={passport.collect}
              label={copy.collect}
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
        ) : (
          <section aria-labelledby="passport-collected" className="flex flex-col gap-3">
            <h2
              id="passport-collected"
              className="font-display text-title font-extrabold text-primary"
            >
              {copy.collected}
            </h2>
            <ul className="grid grid-cols-2 gap-2 @lg:grid-cols-3">
              {collected.map((country) => (
                <li
                  key={country}
                  className="flex min-h-11 min-w-0 items-center gap-2 rounded-control bg-accent px-3 py-2"
                >
                  <Flag region={country} locale={locale} className="h-4" decorative />
                  <span className="min-w-0 flex-1 font-bold text-text [overflow-wrap:break-word] [word-break:auto-phrase]">
                    {regionLabel(country, locale)}
                    {newOnOpen.has(country) && (
                      <>
                        {" "}
                        <span className="inline-block rounded-pill bg-brand px-2 align-middle text-[0.75rem] font-extrabold text-on-brand">
                          <span aria-hidden="true">{copy.newBadge}</span>
                          <span className="sr-only">{copy.newLabel}</span>
                        </span>
                      </>
                    )}
                  </span>
                  <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />
                </li>
              ))}
            </ul>
          </section>
        )}

        <details className="group">
          <summary className="tap-target -mx-2 flex cursor-pointer list-none items-center justify-between gap-4 rounded-control px-2 font-bold text-text hover:bg-accent [&::-webkit-details-marker]:hidden">
            {copy.notCollected(missing.length)}
            <ChevronDown
              aria-hidden="true"
              className="size-5 shrink-0 transition-transform ease-standard duration-fast group-open:rotate-180"
            />
          </summary>
          <ul className="mt-2 grid grid-cols-2 gap-x-4 @lg:grid-cols-3">
            {missing.map((country) => (
              <li key={country} className="flex min-h-9 min-w-0 items-center gap-2 py-1 text-muted">
                <CircleDashed aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 [overflow-wrap:break-word] [word-break:auto-phrase]">
                  {regionLabel(country, locale)}
                </span>
              </li>
            ))}
          </ul>
        </details>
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
