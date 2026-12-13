import { ChevronDown } from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { BRANDING, documentTitle } from "../../config/branding";
import {
  type AgeGroup,
  isValidNickname,
  NICKNAME_MAX_CODE_POINTS,
  type Profile,
  type Region,
  type Subdivision,
} from "../../shared/schemas";
import { Button, Logo } from "../components";
import { LANDING_COPY_I18N } from "../features/landing/copy";
import { OnlineCount } from "../features/presence/OnlineCount";
import { useOnlineCount } from "../features/presence/useOnlineCount";
import { Combobox } from "../features/profile/Combobox";
import { Flag } from "../features/profile/Flag";
import { AGE_GROUP_OPTIONS, ageGroupLabel } from "../features/profile/labels";
import { countrySearchItems, subdivisionSearchItems } from "../features/profile/search";
import { subdivisionFieldLabel, useSubdivisionNames } from "../features/profile/subdivisions";
import { HumanCheck, type HumanCheckProps } from "../features/turnstile/HumanCheck";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import {
  isLocale,
  LOCALE_NAMES,
  LOCALES,
  type Localized,
  useCopy,
  useLocale,
} from "../i18n/locale";
import { cx } from "../lib/cx";

/** The landing tagline in each display language (BRANDING, docs/customization.md). */
export const TAGLINES: Localized<string> = {
  ja: BRANDING.taglineJa,
  en: BRANDING.tagline,
  ko: BRANDING.taglineKo,
  "zh-Hans": BRANDING.taglineZhHans,
  "zh-Hant": BRANDING.taglineZhHant,
  es: BRANDING.taglineEs,
  fr: BRANDING.taglineFr,
  th: BRANDING.taglineTh,
};

export interface LandingPageProps {
  /**
   * Called once the user has pressed the CTA (which is the consent) and passed the human check, i.e. after
   * `POST /api/session` issued the session cookie (I-19), with the optional profile from the form. The
   * WebSocket connection and matching are wired by the shell (I-18).
   */
  onStart: (profile: Profile) => void;
  /** Test seams for the human check (sitekey, session creation). */
  verification?: Omit<HumanCheckProps, "onVerified"> | undefined;
  /**
   * Loads the online count (PRESENCE-02; default `fetchOnline`, `GET /api/online`). Test seam; must keep
   * its identity across renders.
   */
  loadOnline?: (() => Promise<number | null>) | undefined;
}

const linkClass = cx(
  "tap-target inline-flex items-center justify-center rounded-control px-2",
  "text-body text-muted underline-offset-4",
  "transition-colors ease-standard duration-fast hover:text-text hover:underline",
);

/** Form controls: a quiet 1px frame and a small radius, so the pill CTA stays the strong shape. */
const controlClass = cx(
  "min-h-(--tap-target) w-full rounded-[0.5rem] border border-border bg-surface px-3 text-body text-text",
  "transition-colors ease-standard duration-fast",
  "focus-visible:border-primary focus-visible:outline-offset-0",
  "aria-invalid:border-danger",
);

const labelClass = "text-body font-bold text-text";

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="absolute right-6 size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * Display-language switch, top right: the current language's name and a chevron, with the native select
 * laid over them (transparent), so the control is exactly as wide as the name shown and still opens the
 * platform's own picker. The focus ring (2 px) is drawn around the visible part.
 */
function LocaleSwitch() {
  const { locale, setLocale } = useLocale();
  const copy = useCopy(LANDING_COPY_I18N);
  // A native select (I18N-02): five language names do not fit in one row of buttons at 320 px. Each
  // name is written in its own language, so it is found without reading the current one.
  return (
    // Kept in a labelled landmark (as the earlier button row was), so no content sits outside one.
    <nav aria-label={copy.displayLanguage}>
      <label
        className={cx(
          // The visible box is a compact 32 px pill; the transparent select reaches 6 px beyond it on
          // each side, so the tap target is still 44 px tall.
          "relative inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-pill px-2.5",
          "text-body font-bold text-text transition-colors ease-standard duration-fast hover:bg-accent",
          "has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-1 has-[select:focus-visible]:outline-focus has-[select:focus-visible]:outline-solid",
        )}
      >
        <span className="sr-only">{copy.displayLanguage}</span>
        <span aria-hidden="true" lang={locale}>
          {LOCALE_NAMES[locale]}
        </span>
        <ChevronDown aria-hidden="true" focusable="false" className="size-4 shrink-0" />
        <select
          value={locale}
          onChange={(event) => {
            const next = event.target.value;
            if (isLocale(next)) setLocale(next);
          }}
          className="absolute -inset-x-1 -inset-y-1.5 cursor-pointer appearance-none opacity-0 focus-visible:outline-none"
        >
          {LOCALES.map((option) => (
            <option key={option} value={option} lang={option}>
              {LOCALE_NAMES[option]}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  optionLabel,
  unset,
  describedBy,
  disabled,
  onChange,
}: {
  label: string;
  value: T | "";
  options: readonly T[];
  optionLabel: (option: T) => string;
  unset: string;
  describedBy?: string | undefined;
  /** No choice possible yet; `unset` then says why. */
  disabled?: boolean | undefined;
  onChange: (value: T | "") => void;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        aria-describedby={describedBy}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as T | "")}
        className={cx(
          controlClass,
          "cursor-pointer disabled:cursor-not-allowed disabled:bg-background disabled:text-muted",
        )}
      >
        <option value="">{unset}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {optionLabel(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Top screen (docs/design-guidelines.md › Landing, docs/ui-reference.png): the display-language switch
 * top right, the wordmark and tagline, then the optional profile (nickname; age
 * group and country / region side by side), the start CTA and the consent line. Every
 * profile field is optional; the chat starts without any of them. No online count (none exists).
 */
export function LandingPage({ onStart, verification, loadOnline }: LandingPageProps) {
  const { locale } = useLocale();
  const online = useOnlineCount(loadOnline);
  const copy = useCopy(LANDING_COPY_I18N);
  // The human check runs after the CTA.
  const [started, setStarted] = useState(false);
  const [nickname, setNickname] = useState("");
  const [ageGroup, setAgeGroup] = useState<AgeGroup | "">("");
  const [region, setRegionState] = useState<Region | "">("");
  const [subdivision, setSubdivision] = useState<Subdivision | "">("");
  // Changing the country clears the subdivision: it belonged to the old one (GEO-02).
  const setRegion = (next: Region | "") => {
    setRegionState(next);
    setSubdivision("");
  };
  const subdivisions = useSubdivisionNames(region === "other" ? "" : region, locale);
  const [showNicknameError, setShowNicknameError] = useState(false);
  const consentId = useId();
  const nicknameId = useId();
  useDocumentTitle(documentTitle());

  const trimmed = nickname.trim();
  const nicknameValid = trimmed === "" || isValidNickname(trimmed);

  const profile = (): Profile => ({
    ...(trimmed !== "" && { nickname: trimmed }),
    ...(ageGroup !== "" && { ageGroup }),
    ...(region !== "" && { region }),
    ...(region !== "" && subdivision !== "" && { subdivision }),
  });

  const comboboxCopy = useMemo(
    () => ({
      clear: copy.clearSelection,
      resultCount: copy.resultCount,
      noResults: copy.noResults,
    }),
    [copy],
  );
  const subdivisionItems = useMemo(
    () =>
      subdivisions.status === "ready"
        ? subdivisionSearchItems(subdivisions.options, subdivisions.names, subdivisions.allNames)
        : [],
    [subdivisions],
  );

  const subdivisionPlaceholder =
    region === "" || region === "other"
      ? region === ""
        ? copy.subdivisionNeedsCountry
        : copy.subdivisionNotAvailable
      : subdivisions.status === "none"
        ? copy.subdivisionNotAvailable
        : subdivisions.status === "loading"
          ? copy.subdivisionLoading
          : subdivisions.status === "error"
            ? copy.subdivisionLoadFailed
            : copy.unset;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (started) return;
    if (!nicknameValid) {
      setShowNicknameError(true);
      document.getElementById(nicknameId)?.focus();
      return;
    }
    setStarted(true);
  };

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-background">
      <div className="mx-auto flex w-full max-w-content flex-1 flex-col pr-[max(1.5rem,env(safe-area-inset-right))] pl-[max(1.5rem,env(safe-area-inset-left))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="-mr-2 flex justify-end">
          <LocaleSwitch />
        </div>
        <main className="flex flex-1 flex-col lg:justify-center">
          <header className="mt-4 flex flex-col items-center gap-6 text-center sm:gap-8">
            <h1 className="m-0">
              <Logo width={220} className="w-44 sm:w-52" />
            </h1>
            <p
              lang={locale}
              className="font-display text-[2rem] leading-tight font-extrabold text-balance text-text [word-break:auto-phrase] sm:text-[2.5rem]"
            >
              {TAGLINES[locale]}
            </p>
            {/* Close under the tagline: pulls back part of the header gap. */}
            <OnlineCount count={online} className="-mt-3 sm:-mt-5" />
          </header>

          <form noValidate onSubmit={submit} className="mt-8 flex flex-col gap-6 sm:mt-10">
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-3 text-body text-muted">{copy.profileLegend}</legend>
              <div className="flex flex-col gap-1">
                <label htmlFor={nicknameId} className={labelClass}>
                  {copy.nickname}
                </label>
                <input
                  id={nicknameId}
                  type="text"
                  value={nickname}
                  autoComplete="off"
                  maxLength={NICKNAME_MAX_CODE_POINTS * 2}
                  placeholder={copy.nicknamePlaceholder}
                  aria-invalid={showNicknameError && !nicknameValid ? true : undefined}
                  aria-describedby={
                    showNicknameError && !nicknameValid ? `${nicknameId}-error` : undefined
                  }
                  onChange={(event) => setNickname(event.target.value)}
                  onBlur={() => setShowNicknameError(true)}
                  className={cx(controlClass, "placeholder:text-muted")}
                />
                {showNicknameError && !nicknameValid && (
                  <p id={`${nicknameId}-error`} className="font-bold text-danger">
                    {copy.nicknameInvalid}
                  </p>
                )}
              </div>
              <Select
                label={copy.ageGroup}
                value={ageGroup}
                options={AGE_GROUP_OPTIONS}
                optionLabel={(option) => ageGroupLabel(option, locale)}
                unset={copy.unset}
                onChange={setAgeGroup}
              />
              {/* Country, then its subdivision: side by side from `sm`, stacked on phones. */}
              {/* Searchable comboboxes (UI-09); only values from the fixed ISO lists can be chosen. */}
              <div className="flex flex-col gap-3 sm:flex-row">
                <Combobox
                  label={copy.region}
                  value={region}
                  items={countrySearchItems(locale)}
                  icon={(code) => <Flag region={code} locale={locale} decorative />}
                  unsetLabel={copy.unset}
                  copy={comboboxCopy}
                  onChange={setRegion}
                />
                <Combobox
                  label={subdivisionFieldLabel(region === "other" ? "" : region, locale)}
                  value={subdivisions.status === "ready" ? subdivision : ""}
                  items={subdivisionItems}
                  unsetLabel={copy.unset}
                  disabledReason={subdivisionPlaceholder}
                  disabled={subdivisions.status !== "ready"}
                  copy={comboboxCopy}
                  onChange={setSubdivision}
                />
              </div>
            </fieldset>

            <div className="flex flex-col items-center gap-3">
              {/* While the check runs the CTA stays focusable (aria-disabled), so keyboard focus is not lost. */}
              <Button
                type="submit"
                size="lg"
                block
                className="relative aria-disabled:cursor-wait"
                aria-disabled={started || undefined}
                aria-describedby={consentId}
              >
                {copy.cta}
                <ArrowIcon />
              </Button>
              <p
                id={consentId}
                className="text-center text-body text-balance text-muted [word-break:auto-phrase]"
              >
                {copy.consent}
              </p>
              {started && <HumanCheck {...verification} onVerified={() => onStart(profile())} />}
            </div>
          </form>
        </main>

        <footer className="-mx-4 mt-6">
          <nav aria-label={copy.siteInfo}>
            <ul className="flex flex-wrap items-center justify-center">
              <li>
                <a href="/terms" className={linkClass}>
                  {copy.terms}
                </a>
              </li>
              <li>
                <a href="/privacy" className={linkClass}>
                  {copy.privacy}
                </a>
              </li>
              <li>
                <a href="/contact" className={linkClass}>
                  {copy.contact}
                </a>
              </li>
            </ul>
          </nav>
        </footer>
      </div>
    </div>
  );
}
