import { ArrowLeft, Copy } from "lucide-react";
import { type FormEvent, Fragment, useCallback, useEffect, useId, useState } from "react";
import { documentTitle } from "../../config/branding";
import {
  formatRecoveryPhrase,
  normalizeRecoveryPhrase,
  RECOVERY_PHRASE_INPUT_MAX_LENGTH,
} from "../../shared/passport";
import { isValidNickname, NICKNAME_MAX_CODE_POINTS } from "../../shared/schemas";
import { Button, Dialog, Input } from "../components";
import {
  type BackupFailure,
  type BackupResult,
  deleteBackup,
  enableBackup,
  pullPassport,
  reissuePhrase,
  restoreBackup,
  signOutDevice,
  syncPassport,
} from "../features/passport/backup";
import { PASSPORT_COPY, type PassportCopy } from "../features/passport/copy";
import {
  resetPassport,
  setPassportNickname,
  setPassportSettings,
} from "../features/passport/store";
import {
  Divider,
  iconLinkClass,
  PassportCheck,
  PassportFrame,
  Switch,
  SyncBadge,
  type SyncState,
} from "../features/passport/ui";
import { usePassport } from "../features/passport/usePassport";
import { VERIFICATION_COPY_I18N } from "../features/turnstile/copy";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useCopy } from "../i18n/locale";
import { PASSPORT_PATH } from "./PassportPage";

type Confirm = "reissue" | "signOut" | "delete" | "reset";

function failureText(
  reason: BackupFailure,
  copy: PassportCopy,
  verification: (typeof VERIFICATION_COPY_I18N)["ja"],
): string {
  switch (reason) {
    case "capacity":
      return copy.errorCapacity;
    case "turnstile":
      return verification.rejected;
    case "recovery_failed":
      return copy.restoreFailed;
    case "signed_out":
      return copy.lostText;
    case "invalid":
      return copy.errorInvalid;
    case "unavailable":
      return copy.errorUnavailable;
  }
}

export interface PassportSettingsPageProps {
  /** Test seam: the human check's sitekey (`null`: the check cannot start). */
  siteKey?: string | null | undefined;
}

/**
 * Passport settings (PASS-04, docs/pop-passport-plan.md §9.1): nickname, the two switches, the backup with
 * its recovery phrase, restore, reissue and sign-out, and, apart, deleting the server backup and resetting
 * this device, each behind its own confirmation. The phrase is held in memory only while its dialog is
 * open, and leaving the page while it is shown asks first.
 */
export function PassportSettingsPage({ siteKey }: PassportSettingsPageProps) {
  const copy = useCopy(PASSPORT_COPY);
  const verification = useCopy(VERIFICATION_COPY_I18N);
  const passport = usePassport();
  useDocumentTitle(documentTitle(copy.settingsTitle));

  const [nickname, setNickname] = useState(passport.nickname ?? "");
  const [nicknameError, setNicknameError] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [lastSync, setLastSync] = useState<BackupResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [enableCheck, setEnableCheck] = useState(false);
  const [phrase, setPhrase] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  // Keep the field in step when the nickname changes elsewhere (restore, a pull, a reset).
  useEffect(() => {
    setNickname(passport.nickname ?? "");
  }, [passport.nickname]);

  useEffect(() => {
    void pullPassport().then(setLastSync);
  }, []);

  // The phrase is shown once: warn before the page is left while it is on screen.
  useEffect(() => {
    if (phrase === null) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phrase]);

  const syncState: SyncState = !passport.backup.on
    ? "off"
    : lastSync && !lastSync.ok && lastSync.reason === "unavailable"
      ? "unavailable"
      : passport.backup.stampsPending || passport.backup.nicknamePending
        ? "pending"
        : "synced";

  const report = (result: BackupResult, success: string) => {
    if (result.ok) {
      setError("");
      setStatus(success);
    } else {
      setStatus("");
      setError(failureText(result.reason, copy, verification));
    }
  };

  const run = async (task: () => Promise<BackupResult>, success: string) => {
    setBusy(true);
    setError("");
    setStatus(copy.working);
    const result = await task();
    setBusy(false);
    report(result, success);
    return result;
  };

  const saveNickname = (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = nickname.trim();
    if (trimmed !== "" && !isValidNickname(trimmed)) {
      setNicknameError(true);
      return;
    }
    setNicknameError(false);
    const next = trimmed === "" ? null : trimmed;
    if (next === passport.nickname) return;
    setPassportNickname(next);
    setStatus(copy.nicknameSaved);
    void syncPassport().then(setLastSync);
  };

  const onEnableToken = useCallback(
    async (token: string) => {
      setEnableCheck(false);
      setBusy(true);
      setStatus(copy.working);
      const result = await enableBackup(token);
      setBusy(false);
      if (result.ok) {
        setStatus("");
        setError("");
        setLastSync({ ok: true });
        setPhrase(result.phrase);
      } else {
        setStatus("");
        setError(failureText(result.reason, copy, verification));
      }
    },
    [copy, verification],
  );

  const confirmAction = async (kind: Confirm) => {
    setConfirm(null);
    if (kind === "reissue") {
      setBusy(true);
      setStatus(copy.working);
      const result = await reissuePhrase();
      setBusy(false);
      if (result.ok) {
        setStatus("");
        setPhrase(result.phrase);
      } else {
        report(result, "");
      }
    } else if (kind === "signOut") {
      await run(signOutDevice, copy.signedOut);
    } else if (kind === "delete") {
      await run(deleteBackup, copy.deleted);
    } else {
      // Leave the backup first (best effort) so this device stops counting as one of its devices.
      if (passport.backup.on) await signOutDevice();
      resetPassport();
      setLastSync(null);
      setError("");
      setStatus(copy.resetDone);
    }
  };

  const confirmCopy: Record<
    Confirm,
    { title: string; body: string; action: string; danger: boolean }
  > = {
    reissue: {
      title: copy.reissueTitle,
      body: copy.reissueBody,
      action: copy.reissueConfirm,
      danger: false,
    },
    signOut: {
      title: copy.signOutTitle,
      body: copy.signOutBody,
      action: copy.signOutConfirm,
      danger: false,
    },
    delete: {
      title: copy.deleteTitle,
      body: copy.deleteBody,
      action: copy.deleteConfirm,
      danger: true,
    },
    reset: {
      title: copy.resetTitle,
      body: copy.resetBody,
      action: copy.resetConfirm,
      danger: true,
    },
  };
  const current = confirm ? confirmCopy[confirm] : null;
  const on = passport.backup.on;

  return (
    <PassportFrame>
      <header className="flex flex-col items-start gap-4">
        <nav className="-mx-2 -mb-2">
          <a href={PASSPORT_PATH} className={iconLinkClass} aria-label={copy.backToPassport}>
            <ArrowLeft aria-hidden="true" className="size-6" />
          </a>
        </nav>
        <h1 className="font-display text-display font-extrabold text-primary">
          {copy.settingsTitle}
        </h1>
      </header>

      <main className="flex flex-col gap-6">
        <form noValidate onSubmit={saveNickname}>
          <Input
            label={copy.nickname}
            hint={copy.nicknameHint}
            value={nickname}
            autoComplete="off"
            maxLength={NICKNAME_MAX_CODE_POINTS * 2}
            onChange={(event) => setNickname(event.target.value)}
            onBlur={() => saveNickname()}
            {...(nicknameError && { error: copy.nicknameInvalid })}
          />
        </form>

        <Divider />
        <section className="flex flex-col gap-3">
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

        <Divider />
        <section aria-labelledby="passport-backup" className="flex flex-col gap-3">
          <h2 id="passport-backup" className="sr-only">
            {copy.backup}
          </h2>
          {passport.backup.lost && (
            <p className="rounded-control bg-accent px-4 py-3 font-bold text-text">
              {copy.lostText}
            </p>
          )}
          {/* On starts the human check and shows the phrase; off asks before removing this device. */}
          <Switch
            checked={on}
            label={copy.backup}
            hint={on ? copy.backupOnText : copy.backupOffText}
            onChange={(next) => {
              if (busy || enableCheck) return;
              if (next) setEnableCheck(true);
              else setConfirm("signOut");
            }}
          />
          {enableCheck && (
            <PassportCheck siteKey={siteKey} onToken={(t) => void onEnableToken(t)} />
          )}
          {on && (
            <div>
              <SyncBadge state={syncState} />
            </div>
          )}
          {syncState === "unavailable" && (
            <p className="text-body text-text">{copy.unavailableText}</p>
          )}
        </section>

        <Divider />
        <section aria-labelledby="passport-phrase" className="flex flex-col items-start gap-3">
          <h2 id="passport-phrase" className="font-display text-lead font-extrabold text-primary">
            {copy.phraseTitle}
          </h2>
          <p className="text-body text-muted">{copy.appStorageNote}</p>
          {on ? (
            <Button
              variant="secondary"
              block
              disabled={busy}
              className="!border-primary !bg-transparent hover:!bg-accent"
              onClick={() => setConfirm("reissue")}
            >
              {copy.reissue}
            </Button>
          ) : (
            <Button
              variant="ghost"
              disabled={busy}
              className="-mx-2 !px-2 underline underline-offset-4"
              onClick={() => setRestoreOpen(true)}
            >
              {copy.restore}
            </Button>
          )}
        </section>

        <Divider />
        <section aria-labelledby="passport-data" className="flex flex-col gap-1">
          <h2 id="passport-data" className="sr-only">
            {copy.dataTitle}
          </h2>
          {on && (
            <Button
              variant="ghost"
              disabled={busy}
              className="-mx-2 self-start !px-2 !text-danger"
              onClick={() => setConfirm("delete")}
            >
              {copy.deleteBackup}
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={busy}
            className="-mx-2 self-start !px-2 !text-danger"
            onClick={() => setConfirm("reset")}
          >
            {copy.resetDevice}
          </Button>
        </section>

        <p role="status" className="text-body text-text empty:hidden">
          {status}
        </p>
        <p role="alert" className="font-bold text-danger empty:hidden">
          {error}
        </p>
      </main>

      <Dialog
        open={current !== null}
        onClose={() => setConfirm(null)}
        title={current?.title ?? ""}
        description={current?.body ?? ""}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              {copy.cancel}
            </Button>
            <Button
              variant={current?.danger ? "danger" : "primary"}
              onClick={() => confirm && void confirmAction(confirm)}
            >
              {current?.action}
            </Button>
          </>
        }
      />

      <PhraseDialog phrase={phrase} onClose={() => setPhrase(null)} />

      <RestoreDialog
        open={restoreOpen}
        siteKey={siteKey}
        onClose={() => setRestoreOpen(false)}
        onRestored={() => {
          setRestoreOpen(false);
          setLastSync({ ok: true });
          setError("");
          setStatus(copy.restored);
        }}
      />
    </PassportFrame>
  );
}

/** The recovery phrase, shown once right after it was issued. Never stored; gone when closed. */
function PhraseDialog({ phrase, onClose }: { phrase: string | null; onClose: () => void }) {
  const copy = useCopy(PASSPORT_COPY);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (phrase === null) setMessage("");
  }, [phrase]);
  const formatted = phrase === null ? "" : formatRecoveryPhrase(phrase);
  return (
    <Dialog
      open={phrase !== null}
      onClose={onClose}
      title={copy.phraseTitle}
      description={copy.phraseDescription}
      actions={<Button onClick={onClose}>{copy.phraseDone}</Button>}
    >
      <p
        translate="no"
        className="rounded-control border-2 border-primary px-4 py-3 text-center font-mono text-lead font-bold tracking-wider text-primary select-all"
      >
        {/* Lines break only between the groups of four, never inside one. */}
        {formatted.split("-").map((group, index) => (
          <Fragment key={group + String(index)}>
            {index > 0 && (
              <>
                -<wbr />
              </>
            )}
            {group}
          </Fragment>
        ))}
      </p>
      <Button
        variant="secondary"
        block
        onClick={() => {
          navigator.clipboard?.writeText(formatted).then(
            () => setMessage(copy.copied),
            () => setMessage(copy.copyFailed),
          ) ?? setMessage(copy.copyFailed);
        }}
      >
        <Copy aria-hidden="true" className="size-5" />
        {copy.copy}
      </Button>
      <p role="status" className="text-body text-text empty:hidden">
        {message}
      </p>
      <p className="font-bold text-danger">{copy.phraseWarning}</p>
    </Dialog>
  );
}

/** Enter a recovery phrase, pass the human check, then restore. */
function RestoreDialog({
  open,
  siteKey,
  onClose,
  onRestored,
}: {
  open: boolean;
  siteKey: string | null | undefined;
  onClose: () => void;
  onRestored: () => void;
}) {
  const copy = useCopy(PASSPORT_COPY);
  const verification = useCopy(VERIFICATION_COPY_I18N);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  useEffect(() => {
    if (!open) {
      setValue("");
      setError("");
      setChecking(null);
      setBusy(false);
    }
  }, [open]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeRecoveryPhrase(value);
    if (normalized === null) {
      setError(copy.phraseFormat);
      return;
    }
    setError("");
    setChecking(normalized);
  };

  const onToken = async (token: string) => {
    const phrase = checking;
    setChecking(null);
    if (phrase === null) return;
    setBusy(true);
    const result = await restoreBackup(phrase, token);
    setBusy(false);
    if (result.ok) onRestored();
    else setError(failureText(result.reason, copy, verification));
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={copy.restoreTitle}
      description={copy.restoreDescription}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button type="submit" form={formId} disabled={busy || checking !== null}>
            {copy.restoreSubmit}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-3">
        <Input
          label={copy.phraseLabel}
          hint={copy.phraseHint}
          value={value}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          translate="no"
          maxLength={RECOVERY_PHRASE_INPUT_MAX_LENGTH}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX"
          onChange={(event) => setValue(event.target.value)}
          {...(error && { error })}
        />
      </form>
      {checking !== null && <PassportCheck siteKey={siteKey} onToken={(t) => void onToken(t)} />}
      {busy && (
        <p role="status" className="text-body text-muted">
          {copy.working}
        </p>
      )}
    </Dialog>
  );
}
