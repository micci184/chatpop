import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AlertEnvironment,
  createMatchAlerts,
  notificationPermission,
  notificationSupport,
  requestNotificationPermission,
} from "../../../src/client/features/notify/alerts";
import { MATCH_ALERT_COPY } from "../../../src/client/features/notify/copy";
import { MatchAlertSettings } from "../../../src/client/features/notify/MatchAlertSettings";
import {
  MATCH_ALERT_STORAGE_KEY,
  parseMatchAlertSettings,
  readMatchAlertSettings,
  resetMatchAlertSettingsForTests,
  setMatchAlertSettings,
} from "../../../src/client/features/notify/settings";
import { LocaleProvider } from "../../../src/client/i18n/locale";
import { BRANDING } from "../../../src/config/branding";
import { expectNoAxeViolations } from "./axe";

// NOTIFY-01: a sound and, while the page is hidden, a notification when a partner is found.

const JA = MATCH_ALERT_COPY.ja;
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetMatchAlertSettingsForTests();
  vi.restoreAllMocks();
});

/** A browser stand-in: a mocked Notification API and an AudioContext that counts tones. */
function fakeEnvironment(
  options: {
    permission?: NotificationPermission;
    answer?: NotificationPermission;
    hidden?: boolean;
    userAgent?: string;
    noNotification?: boolean;
  } = {},
) {
  let permission = options.permission ?? "default";
  const shown: { title: string; options: NotificationOptions | undefined; closed: boolean }[] = [];
  const created: FakeNotification[] = [];
  class FakeNotification {
    static get permission() {
      return permission;
    }
    static requestPermission = vi.fn(async () => {
      permission = options.answer ?? "granted";
      return permission;
    });
    onclick: ((event: Event) => unknown) | null = null;
    readonly record: (typeof shown)[number];
    constructor(title: string, init?: NotificationOptions) {
      this.record = { title, options: init, closed: false };
      shown.push(this.record);
      created.push(this);
    }
    close() {
      this.record.closed = true;
    }
  }
  const oscillators = vi.fn();
  const audio = {
    state: "running",
    currentTime: 0,
    destination: {} as AudioNode,
    resume: vi.fn(async () => {}),
    createOscillator: () => {
      oscillators();
      return {
        type: "sine",
        frequency: { value: 0 },
        connect: (node: unknown) => node,
        start: () => {},
        stop: () => {},
      } as unknown as OscillatorNode;
    },
    createGain: () =>
      ({
        gain: {
          setValueAtTime: () => {},
          linearRampToValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: (node: unknown) => node,
      }) as unknown as GainNode,
  };
  let hidden = options.hidden ?? true;
  const visibleListeners = new Set<() => void>();
  const focusWindow = vi.fn();
  const env: AlertEnvironment = {
    userAgent: options.userAgent ?? DESKTOP,
    maxTouchPoints: 0,
    notificationApi: () =>
      options.noNotification ? undefined : (FakeNotification as unknown as never),
    createAudioContext: () => audio,
    isHidden: () => hidden,
    onVisible: (listener) => {
      visibleListeners.add(listener);
      return () => visibleListeners.delete(listener);
    },
    focusWindow,
  };
  return {
    env,
    shown,
    created,
    oscillators,
    focusWindow,
    requestPermission: FakeNotification.requestPermission,
    show() {
      hidden = false;
      for (const listener of [...visibleListeners]) listener();
    },
  };
}

describe("match alert settings", () => {
  it("are off unless a valid record says otherwise, and stay on this device", () => {
    for (const raw of [null, "", "{", '{"v":2,"sound":true}', '{"v":1,"sound":"yes"}']) {
      expect(parseMatchAlertSettings(raw)).toEqual({ sound: false, notify: false });
    }
    setMatchAlertSettings({ sound: true });
    expect(JSON.parse(localStorage.getItem(MATCH_ALERT_STORAGE_KEY) ?? "")).toEqual({
      v: 1,
      sound: true,
      notify: false,
    });
    resetMatchAlertSettingsForTests();
    expect(readMatchAlertSettings()).toEqual({ sound: true, notify: false });
  });
});

describe("notification support", () => {
  it.each([
    [DESKTOP, "supported"],
    [ANDROID, "unsupported"],
    [IPHONE, "unsupported"],
  ] as const)("knows whether %s can show one from the page", (userAgent, support) => {
    expect(notificationSupport(fakeEnvironment({ userAgent }).env)).toBe(support);
  });

  it("is unsupported without the API, and reports each permission state", () => {
    expect(notificationPermission(fakeEnvironment({ noNotification: true }).env)).toBe(
      "unsupported",
    );
    for (const permission of ["granted", "denied", "default"] as const) {
      expect(notificationPermission(fakeEnvironment({ permission }).env)).toBe(permission);
    }
  });

  it("asks the browser only while the answer is still open", async () => {
    const denied = fakeEnvironment({ permission: "denied" });
    expect(await requestNotificationPermission(denied.env)).toBe("denied");
    expect(denied.requestPermission).not.toHaveBeenCalled();
    const open = fakeEnvironment({ permission: "default", answer: "granted" });
    expect(await requestNotificationPermission(open.env)).toBe("granted");
    expect(open.requestPermission).toHaveBeenCalledTimes(1);
  });
});

describe("alerts on a match", () => {
  it("do nothing with both settings off (the default)", () => {
    const fake = fakeEnvironment({ permission: "granted" });
    const alerts = createMatchAlerts(fake.env);
    alerts.unlock();
    alerts.matchFound("m1", "ja");
    expect(fake.oscillators).not.toHaveBeenCalled();
    expect(fake.shown).toEqual([]);
  });

  it("play one short tone per match, even when the page is visible", () => {
    setMatchAlertSettings({ sound: true });
    const fake = fakeEnvironment({ hidden: false });
    const alerts = createMatchAlerts(fake.env);
    alerts.unlock();
    alerts.matchFound("m1", "ja");
    alerts.matchFound("m1", "ja");
    expect(fake.oscillators).toHaveBeenCalledTimes(2); // two notes of one tone
    alerts.matchFound("m2", "ja");
    expect(fake.oscillators).toHaveBeenCalledTimes(4);
    expect(fake.shown).toEqual([]);
  });

  it("show one notification per match while hidden, with nothing about the partner", () => {
    setMatchAlertSettings({ notify: true });
    const fake = fakeEnvironment({ permission: "granted" });
    const alerts = createMatchAlerts(fake.env);
    alerts.matchFound("m1", "ko");
    alerts.matchFound("m1", "ko");
    expect(fake.shown).toHaveLength(1);
    expect(fake.shown[0]?.title).toBe(BRANDING.name);
    expect(fake.shown[0]?.options).toMatchObject({
      body: MATCH_ALERT_COPY.ko.notificationBody,
      icon: "/assets/icon-192.png",
      lang: "ko",
    });
    expect(Object.keys(fake.shown[0]?.options ?? {}).sort()).toEqual(
      ["body", "icon", "lang", "silent", "tag"].sort(),
    );
  });

  it("show no notification while the page is visible or without permission", () => {
    setMatchAlertSettings({ notify: true });
    const visible = fakeEnvironment({ permission: "granted", hidden: false });
    createMatchAlerts(visible.env).matchFound("m1", "ja");
    expect(visible.shown).toEqual([]);
    for (const permission of ["default", "denied"] as const) {
      const fake = fakeEnvironment({ permission });
      createMatchAlerts(fake.env).matchFound("m1", "ja");
      expect(fake.shown).toEqual([]);
    }
    const phone = fakeEnvironment({ permission: "granted", userAgent: ANDROID });
    createMatchAlerts(phone.env).matchFound("m1", "ja");
    expect(phone.shown).toEqual([]);
  });

  it("close the notification when the page comes back, and focus it on a click", () => {
    setMatchAlertSettings({ notify: true });
    const fake = fakeEnvironment({ permission: "granted" });
    const alerts = createMatchAlerts(fake.env);
    alerts.matchFound("m1", "ja");
    fake.show();
    expect(fake.shown[0]?.closed).toBe(true);

    const other = fakeEnvironment({ permission: "granted" });
    createMatchAlerts(other.env).matchFound("m2", "ja");
    other.created[0]?.onclick?.(new Event("click"));
    expect(other.focusWindow).toHaveBeenCalledTimes(1);
    expect(other.shown[0]?.closed).toBe(true);
  });
});

describe("the settings dialog on the top page", () => {
  beforeEach(() => {
    document.title = "chatpop";
  });

  function renderSettings(env: AlertEnvironment) {
    return render(
      <LocaleProvider initial="ja">
        <MatchAlertSettings environment={env} />
      </LocaleProvider>,
    );
  }

  async function openDialog() {
    await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${JA.title}`) }));
    return screen.getByRole("dialog", { name: JA.title });
  }

  it("asks for permission only when the notification switch is clicked", async () => {
    const fake = fakeEnvironment({ permission: "default", answer: "granted" });
    renderSettings(fake.env);
    const dialog = await openDialog();
    expect(fake.requestPermission).not.toHaveBeenCalled();
    const sound = within(dialog).getByRole("switch", { name: JA.soundLabel });
    const notify = within(dialog).getByRole("switch", { name: JA.notifyLabel });
    expect(sound.getAttribute("aria-checked")).toBe("false");
    expect(notify.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(sound);
    expect(fake.requestPermission).not.toHaveBeenCalled();
    await userEvent.click(notify);
    expect(fake.requestPermission).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(notify.getAttribute("aria-checked")).toBe("true"));
    expect(readMatchAlertSettings()).toEqual({ sound: true, notify: true });
    expect(within(dialog).getByText(JA.caveat)).toBeTruthy();
    await expectNoAxeViolations();
  });

  it("keeps the switch off and explains how to allow it after a refusal", async () => {
    const fake = fakeEnvironment({ permission: "default", answer: "denied" });
    renderSettings(fake.env);
    const dialog = await openDialog();
    const notify = within(dialog).getByRole("switch", { name: JA.notifyLabel });
    await userEvent.click(notify);
    await waitFor(() => expect(within(dialog).getByText(JA.notifyDenied)).toBeTruthy());
    expect(notify.getAttribute("aria-checked")).toBe("false");
    expect(readMatchAlertSettings().notify).toBe(false);
    // Asked once; a later click does not ask again (the browser answered).
    await userEvent.click(notify);
    expect(fake.requestPermission).toHaveBeenCalledTimes(1);
  });

  it("offers only the sound where the page cannot notify", async () => {
    renderSettings(fakeEnvironment({ userAgent: IPHONE }).env);
    const dialog = await openDialog();
    expect(within(dialog).queryByRole("switch", { name: JA.notifyLabel })).toBeNull();
    expect(within(dialog).getByText(JA.notifyUnsupported)).toBeTruthy();
    expect(within(dialog).getByRole("switch", { name: JA.soundLabel })).toBeTruthy();
  });

  it("shows a withdrawn permission as off", async () => {
    setMatchAlertSettings({ notify: true });
    renderSettings(fakeEnvironment({ permission: "denied" }).env);
    expect(screen.getByRole("button", { name: new RegExp(`^${JA.title}`) }).textContent).toContain(
      JA.state(false, false),
    );
    await act(async () => {});
  });
});
