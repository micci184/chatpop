import { Bell } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button, Dialog } from "../../components";
import { useCopy } from "../../i18n/locale";
import { Switch } from "../passport/ui";
import {
  type AlertEnvironment,
  browserAlertEnvironment,
  type NotificationPermissionState,
  notificationPermission,
  requestNotificationPermission,
} from "./alerts";
import { MATCH_ALERT_COPY } from "./copy";
import {
  readMatchAlertSettings,
  setMatchAlertSettings,
  subscribeMatchAlertSettings,
} from "./settings";

export function useMatchAlertSettings() {
  return useSyncExternalStore(
    subscribeMatchAlertSettings,
    readMatchAlertSettings,
    readMatchAlertSettings,
  );
}

/**
 * "Alert me when someone is found" on the top page (NOTIFY-01): a quiet row that opens the sound and
 * notification switches, both off by default. Turning notifications on asks the browser's permission from that
 * click only; a refusal leaves the switch off and says how to change it. Browsers that cannot show a
 * notification from the page (phones) say so instead of offering the switch.
 */
export function MatchAlertSettings({ environment }: { environment?: AlertEnvironment }) {
  const copy = useCopy(MATCH_ALERT_COPY);
  const settings = useMatchAlertSettings();
  const [env] = useState(() => environment ?? browserAlertEnvironment());
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState<NotificationPermissionState>(() =>
    notificationPermission(env),
  );
  // A permission withdrawn in the browser turns the notification off here too.
  const notifyOn = settings.notify && permission === "granted";

  const toggleNotify = async (checked: boolean) => {
    if (!checked) {
      setMatchAlertSettings({ notify: false });
      return;
    }
    const result = await requestNotificationPermission(env);
    setPermission(result);
    setMatchAlertSettings({ notify: result === "granted" });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPermission(notificationPermission(env));
          setOpen(true);
        }}
        className="tap-target -mx-2 flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 text-left transition-colors ease-standard duration-fast hover:bg-accent"
      >
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-pill bg-accent text-primary"
        >
          <Bell className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-display text-lead font-extrabold text-primary [word-break:auto-phrase]">
            {copy.title}
          </span>
          <span className="text-body text-muted">{copy.state(settings.sound, notifyOn)}</span>
        </span>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={copy.title}
        description={copy.description}
        actions={
          <Button variant="secondary" onClick={() => setOpen(false)}>
            {copy.close}
          </Button>
        }
      >
        <Switch
          checked={settings.sound}
          label={copy.soundLabel}
          hint={copy.soundHint}
          onChange={(checked) => setMatchAlertSettings({ sound: checked })}
        />
        {permission === "unsupported" ? (
          <p className="text-body text-muted">{copy.notifyUnsupported}</p>
        ) : (
          <Switch
            checked={notifyOn}
            label={copy.notifyLabel}
            hint={permission === "denied" ? copy.notifyDenied : copy.notifyHint}
            onChange={(checked) => void toggleNotify(checked)}
          />
        )}
        <p className="text-body text-muted">{copy.caveat}</p>
      </Dialog>
    </>
  );
}
