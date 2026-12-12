import { type FormEvent, useId, useState } from "react";
import { BRANDING, documentTitle } from "../../config/branding";
import {
  type AgeGroup,
  type ConversationLanguage,
  isValidNickname,
  NICKNAME_MAX_CODE_POINTS,
  type Profile,
  type Region,
} from "../../shared/schemas";
import { Button, Logo, Swoosh } from "../components";
import { LANDING_COPY_I18N } from "../features/landing/copy";
import {
  AGE_GROUP_OPTIONS,
  ageGroupLabel,
  LANGUAGE_OPTIONS,
  languageLabel,
  REGION_OPTIONS,
  regionLabel,
} from "../features/profile/labels";
import { HumanCheck, type HumanCheckProps } from "../features/turnstile/HumanCheck";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { LOCALE_NAMES, LOCALES, useCopy, useLocale } from "../i18n/locale";
import { cx } from "../lib/cx";

export interface LandingPageProps {
  /**
   * Called once the user has pressed the CTA (which is the consent) and passed the human check, i.e. after
   * `POST /api/session` issued the session cookie (I-19), with the optional profile from the form. The
   * WebSocket connection and matching are wired by the shell (I-18).
   */
  onStart: (profile: Profile) => void;
  /** Test seams for the human check (sitekey, session creation). */
  verification?: Omit<HumanCheckProps, "onVerified"> | undefined;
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

/** Display-language switch, top right: plain text buttons, the current one marked by weight and `aria-pressed`. */
function LocaleSwitch() {
  const { locale, setLocale } = useLocale();
  const copy = useCopy(LANDING_COPY_I18N);
  return (
    <nav aria-label={copy.displayLanguage} className="flex items-center">
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={locale === option}
          onClick={() => setLocale(option)}
          className={cx(
            "tap-target rounded-control px-2 text-body transition-colors ease-standard duration-fast hover:bg-accent",
            locale === option ? "font-bold text-text" : "text-muted",
          )}
        >
          {LOCALE_NAMES[option]}
        </button>
      ))}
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
  onChange,
}: {
  label: string;
  value: T | "";
  options: readonly T[];
  optionLabel: (option: T) => string;
  unset: string;
  describedBy?: string | undefined;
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
        onChange={(event) => onChange(event.target.value as T | "")}
        className={cx(controlClass, "cursor-pointer")}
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
 * top right, the wordmark and tagline, one lime paint stroke, then the optional profile (nickname; age
 * group and country / region side by side; chat language), the start CTA and the consent line. Every
 * profile field is optional; the chat starts without any of them. No online count (none exists).
 */
export function LandingPage({ onStart, verification }: LandingPageProps) {
  const { locale } = useLocale();
  const copy = useCopy(LANDING_COPY_I18N);
  // The human check runs after the CTA.
  const [started, setStarted] = useState(false);
  const [nickname, setNickname] = useState("");
  const [ageGroup, setAgeGroup] = useState<AgeGroup | "">("");
  const [region, setRegion] = useState<Region | "">("");
  const [language, setLanguage] = useState<ConversationLanguage | "">("");
  const [showNicknameError, setShowNicknameError] = useState(false);
  const consentId = useId();
  const nicknameId = useId();
  const languageHintId = useId();
  useDocumentTitle(documentTitle());

  const trimmed = nickname.trim();
  const nicknameValid = trimmed === "" || isValidNickname(trimmed);

  const profile = (): Profile => ({
    ...(trimmed !== "" && { nickname: trimmed }),
    ...(ageGroup !== "" && { ageGroup }),
    ...(region !== "" && { region }),
    ...(language !== "" && { language }),
  });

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
              {locale === "ja" ? BRANDING.taglineJa : BRANDING.tagline}
            </p>
          </header>

          {/* The paint stroke runs edge to edge (bleeding past the page padding), never behind text. */}
          <div className="relative h-20 flex-none sm:h-24">
            <Swoosh className="absolute inset-y-3 -right-6 -left-6 h-[calc(100%-1.5rem)] w-[calc(100%+3rem)] lg:right-auto lg:left-[calc(50%-50vw)] lg:w-screen" />
          </div>

          <form noValidate onSubmit={submit} className="flex flex-col gap-6">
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
              <div className="flex gap-3">
                <Select
                  label={copy.ageGroup}
                  value={ageGroup}
                  options={AGE_GROUP_OPTIONS}
                  optionLabel={(option) => ageGroupLabel(option, locale)}
                  unset={copy.unset}
                  onChange={setAgeGroup}
                />
                <Select
                  label={copy.region}
                  value={region}
                  options={REGION_OPTIONS}
                  optionLabel={(option) => regionLabel(option, locale)}
                  unset={copy.unset}
                  onChange={setRegion}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Select
                  label={copy.language}
                  value={language}
                  options={LANGUAGE_OPTIONS}
                  optionLabel={(option) => languageLabel(option, locale)}
                  unset={copy.unset}
                  describedBy={languageHintId}
                  onChange={setLanguage}
                />
                <p id={languageHintId} className="text-body text-muted">
                  {copy.languageHint}
                </p>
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
