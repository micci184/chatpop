import { Check, ChevronDown, ChevronRight, Stamp } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { documentTitle } from "../../config/branding";
import { PASSPORT } from "../../config/passport";
import {
  type AgeGroup,
  isValidNickname,
  NICKNAME_MAX_CODE_POINTS,
  type Profile,
  type Region,
  type Subdivision,
} from "../../shared/schemas";
import { Button, Logo } from "../components";
import { OpeningNotice } from "../features/hours/OpeningNotice";
import { useOpeningStatus } from "../features/hours/useOpeningStatus";
import { InstallHint } from "../features/install/InstallHint";
import { LANDING_COPY_I18N } from "../features/landing/copy";
import { clearLandingDraft, readLandingDraft, saveLandingDraft } from "../features/landing/draft";
import { TAGLINES } from "../features/landing/taglines";
import { matchAlerts } from "../features/notify/alerts";
import { MatchAlertSettings } from "../features/notify/MatchAlertSettings";
import { readMatchAlertSettings } from "../features/notify/settings";
import { PASSPORT_CHAT_COPY } from "../features/passport/chatCopy";
import { usePassport } from "../features/passport/usePassport";
import { OnlineCount } from "../features/presence/OnlineCount";
import { useOnlineCount } from "../features/presence/useOnlineCount";
import { Combobox } from "../features/profile/Combobox";
import { Flag } from "../features/profile/Flag";
import { AGE_GROUP_OPTIONS, ageGroupLabel } from "../features/profile/labels";
import { countrySearchItems, subdivisionSearchItems } from "../features/profile/search";
import { subdivisionFieldLabel, useSubdivisionNames } from "../features/profile/subdivisions";
import { ShareService } from "../features/share/ShareService";
import { ThemeSettings } from "../features/theme/ThemeSettings";
import { TranslationSettings } from "../features/translation/TranslationSettings";
import { HumanCheck, type HumanCheckProps } from "../features/turnstile/HumanCheck";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { LOCALE_NAMES, LOCALES, type Locale, useCopy, useLocale } from "../i18n/locale";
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
 * Display-language switch, top right: the current language's name and a chevron. It opens a short list
 * below it (a disclosure: button + list of buttons, like the chat menu), so the list always drops down
 * from the switch. A native select was used before, but the macOS picker lays the list over the switch
 * with the chosen entry on it, so with a late entry (ไทย) chosen the list rose off the top of the screen.
 * The current language is marked with a check and bold text, not color alone; each name is in its own
 * language, so it is found without reading the current one.
 */
function LocaleSwitch() {
  const { locale, setLocale } = useLocale();
  const copy = useCopy(LANDING_COPY_I18N);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLButtonElement>("[aria-current]")?.focus();
    const outside = (target: EventTarget | null) =>
      target instanceof Node &&
      !listRef.current?.contains(target) &&
      !triggerRef.current?.contains(target);
    const onPointerDown = (event: PointerEvent) => {
      if (outside(event.target)) setOpen(false);
    };
    // Tabbing out closes it, so it never covers the form unattended.
    const onFocusIn = (event: FocusEvent) => {
      if (outside(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // ↑ / ↓ (wrapping), Home and End move between the entries; Tab works as usual.
  const onListKeyDown = (event: ReactKeyboardEvent<HTMLUListElement>) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "ArrowDown"
        ? (index + 1) % items.length
        : event.key === "ArrowUp"
          ? (index - 1 + items.length) % items.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.focus();
  };

  const choose = (next: Locale) => {
    triggerRef.current?.focus();
    setOpen(false);
    setLocale(next);
  };

  return (
    // Kept in a labelled landmark (as the earlier button row was), so no content sits outside one.
    <nav aria-label={copy.displayLanguage} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          // Looks like a compact 32 px pill; the button around it is the 44 px tap target.
          "group tap-target grid cursor-pointer place-items-center rounded-pill",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus focus-visible:outline-solid",
        )}
      >
        <span
          className={cx(
            "inline-flex h-8 items-center gap-1 rounded-pill px-2.5 text-body font-bold text-text",
            "transition-colors ease-standard duration-fast group-hover:bg-accent",
            open && "bg-accent",
          )}
        >
          {/* The name starts with the visible label (the language), then says what it switches. */}
          <span lang={locale}>{LOCALE_NAMES[locale]}</span>
          <span className="sr-only">{` (${copy.displayLanguage})`}</span>
          <ChevronDown
            aria-hidden="true"
            focusable="false"
            className={cx("size-4 shrink-0", open && "rotate-180")}
          />
        </span>
      </button>
      {/* Rendered only while open, so its entries are never in the Tab order when closed. */}
      {open && (
        <ul
          ref={listRef}
          id={listId}
          onKeyDown={onListKeyDown}
          className={cx(
            // Same look as the search lists (UI-09): Surface with a thin border, no shadow or animation.
            "absolute top-full right-0 z-20 mt-1 min-w-44 overflow-y-auto overscroll-contain",
            "max-h-[calc(100dvh-5rem)] rounded-[0.5rem] border border-border bg-surface py-1",
          )}
        >
          {LOCALES.map((option) => {
            const current = option === locale;
            return (
              <li key={option}>
                <button
                  type="button"
                  lang={option}
                  aria-current={current || undefined}
                  onClick={() => choose(option)}
                  className={cx(
                    "tap-target flex w-full cursor-pointer items-center gap-2 px-3 text-left text-body text-text",
                    "hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
                    current && "font-bold",
                  )}
                >
                  <Check
                    aria-hidden="true"
                    focusable="false"
                    className={cx("size-4 shrink-0", !current && "invisible")}
                  />
                  {LOCALE_NAMES[option]}
                </button>
              </li>
            );
          })}
        </ul>
      )}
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
  // A form left for POP Passport comes back as it was (PASS-04, `features/landing/draft.ts`).
  const [draft] = useState(readLandingDraft);
  useEffect(() => clearLandingDraft(), []);
  const [nickname, setNickname] = useState(draft?.nickname ?? "");
  const [ageGroup, setAgeGroup] = useState<AgeGroup | "">(draft?.ageGroup ?? "");
  const [region, setRegionState] = useState<Region | "">(draft?.region ?? "");
  const [subdivision, setSubdivision] = useState<Subdivision | "">(draft?.subdivision ?? "");
  const passportCopy = useCopy(PASSPORT_CHAT_COPY);
  const passport = usePassport();
  const collectedCount = Object.keys(passport.stamps).length;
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

  // Opening hours (HOURS-01): while closed the notice replaces the profile form and the start button; the
  // server refuses a search anyway.
  const opening = useOpeningStatus();
  const closed = !opening.status.open;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (started || closed) return;
    if (!nicknameValid) {
      setShowNicknameError(true);
      document.getElementById(nicknameId)?.focus();
      return;
    }
    // The Start click is the gesture browsers require before a page may play sound (NOTIFY-01).
    if (readMatchAlertSettings().sound) matchAlerts().unlock();
    setStarted(true);
  };

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-background">
      <div className="mx-auto flex w-full max-w-content flex-1 flex-col pr-[max(1.5rem,env(safe-area-inset-right))] pl-[max(1.5rem,env(safe-area-inset-left))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="-mr-2 flex justify-end">
          <LocaleSwitch />
        </div>
        <main className="flex flex-1 flex-col lg:justify-center">
          <header className="mt-4 flex flex-col items-center gap-4 text-center sm:gap-5">
            <h1 className="m-0">
              <Logo width={220} className="w-44 sm:w-52" />
            </h1>
            <p
              lang={locale}
              className="text-lead font-medium text-balance text-text [word-break:auto-phrase] sm:text-[1.25rem]"
            >
              {TAGLINES[locale]}
            </p>
            {/* While closed nobody can be searching, so a count would only read as "empty". */}
            <OnlineCount count={closed ? null : online} />
          </header>

          <form noValidate onSubmit={submit} className="mt-8 flex flex-col gap-6 sm:mt-10">
            {/* While closed only the notice is shown: a profile form without a start button would mislead. */}
            {!closed && (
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
            )}

            <div className="flex flex-col items-center gap-3">
              <OpeningNotice status={opening.status} now={opening.now} />
              {/* While the check runs the CTA stays focusable (aria-disabled), so keyboard focus is not lost. */}
              {!closed && (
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
              )}
              {!closed && (
                <p
                  id={consentId}
                  className="text-center text-body text-balance text-muted [word-break:auto-phrase]"
                >
                  {copy.consent}
                </p>
              )}
              {started && !closed && (
                <HumanCheck {...verification} onVerified={() => onStart(profile())} />
              )}
            </div>
          </form>

          {/* Extras under the start form; the rule disappears when there is nothing to show. */}
          <div className="mt-8 flex flex-col border-t border-border/40 pt-4">
            {PASSPORT.enabled && (
              <a
                href="/passport"
                className="tap-target -mx-2 flex items-center gap-3 rounded-control px-2 py-2 transition-colors ease-standard duration-fast hover:bg-accent"
                onClick={() => saveLandingDraft({ nickname, ageGroup, region, subdivision })}
              >
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-pill bg-brand text-on-brand"
                >
                  <Stamp className="size-5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-display text-lead font-extrabold text-primary">
                    {passportCopy.entry}
                  </span>
                  <span className="text-body text-muted [word-break:auto-phrase]">
                    {passportCopy.entryTagline}
                  </span>
                </span>
                {collectedCount > 0 && (
                  <span className="shrink-0 rounded-pill bg-accent px-2.5 font-bold leading-7 text-text tabular-nums">
                    <span aria-hidden="true">{collectedCount}</span>
                    <span className="sr-only">{passportCopy.entryCount(collectedCount)}</span>
                  </span>
                )}
                <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-primary" />
              </a>
            )}
            <MatchAlertSettings />
            <TranslationSettings />
            <ThemeSettings />
            <ShareService />
            <InstallHint />
          </div>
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
