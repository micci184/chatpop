import { BRANDING } from "../../../config/branding";
import type { Locale } from "../../i18n/locale";
import { MATCH_ALERT_COPY } from "./copy";
import { readMatchAlertSettings } from "./settings";

/**
 * Telling someone who looks away that a partner was found (NOTIFY-01): a short tone and, while the page is
 * hidden, a browser notification. Both only when switched on (`settings.ts`), once per match, and never with
 * anything about the partner: the notification says the brand name and a fixed line. Nothing goes over the
 * network; the existing on-screen and screen-reader announcement of the match stays the main cue.
 */

export type NotificationSupport = "supported" | "unsupported";
export type NotificationPermissionState = "granted" | "denied" | "default" | "unsupported";

interface NotificationLike {
  onclick: ((this: NotificationLike, event: Event) => unknown) | null;
  close(): void;
}
interface NotificationApi {
  readonly permission: NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  new (title: string, options?: NotificationOptions): NotificationLike;
}
interface ToneContext {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: AudioNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
}

/** Test seams: the browser APIs the alerts use. */
export interface AlertEnvironment {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
  notificationApi(): NotificationApi | undefined;
  createAudioContext(): ToneContext | null;
  isHidden(): boolean;
  onVisible(listener: () => void): () => void;
  focusWindow(): void;
}

/**
 * Whether this browser can show a notification from the page itself. Phones cannot without a Service Worker
 * (Android Chrome refuses `new Notification()`, iOS only offers it to installed apps through one), and chatpop
 * has none (PWA-01), so phones get the sound only.
 */
export function notificationSupport(env: AlertEnvironment): NotificationSupport {
  if (!env.notificationApi()) return "unsupported";
  const ua = env.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && env.maxTouchPoints > 1);
  if (ios || /Android/.test(ua)) return "unsupported";
  return "supported";
}

export function notificationPermission(env: AlertEnvironment): NotificationPermissionState {
  if (notificationSupport(env) === "unsupported") return "unsupported";
  return env.notificationApi()?.permission ?? "unsupported";
}

/** Asks the browser for permission. Call only from the user's own click on the switch. */
export async function requestNotificationPermission(
  env: AlertEnvironment,
): Promise<NotificationPermissionState> {
  const api = env.notificationApi();
  if (!api || notificationSupport(env) === "unsupported") return "unsupported";
  if (api.permission !== "default") return api.permission;
  try {
    return await api.requestPermission();
  } catch {
    return "default";
  }
}

/** How many recent match ids are remembered to alert once per match. */
const REMEMBERED_MATCHES = 16;

export interface MatchAlerts {
  /** Prepare the tone inside a user gesture (the Start click): browsers only let audio start from one. */
  unlock(): void;
  /** A partner was found: alert once for this match, as the settings say. */
  matchFound(matchId: string, locale: Locale): void;
}

export function createMatchAlerts(env: AlertEnvironment): MatchAlerts {
  let audio: ToneContext | null = null;
  const alerted: string[] = [];

  const tone = () => {
    if (!audio) return;
    if (audio.state === "suspended") void audio.resume().catch(() => {});
    const start = audio.currentTime + 0.01;
    // Two short, soft notes, rising: about 0.3 s in all.
    for (const [offset, frequency] of [
      [0, 660],
      [0.14, 990],
    ] as const) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      const at = start + offset;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.08, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.17);
    }
  };

  const notify = (locale: Locale, silent: boolean) => {
    const api = env.notificationApi();
    if (!api || notificationSupport(env) !== "supported" || api.permission !== "granted") return;
    if (!env.isHidden()) return;
    let notification: NotificationLike;
    try {
      notification = new api(BRANDING.name, {
        body: MATCH_ALERT_COPY[locale].notificationBody,
        icon: "/assets/icon-192.png",
        lang: locale,
        tag: "chatpop-match",
        // Our own tone already played when the sound is on; otherwise the system's sound may play.
        silent,
      });
    } catch {
      return;
    }
    const stop = env.onVisible(() => {
      notification.close();
      stop();
    });
    notification.onclick = () => {
      env.focusWindow();
      notification.close();
      stop();
    };
  };

  return {
    unlock() {
      try {
        audio ??= env.createAudioContext();
        if (audio?.state === "suspended") void audio.resume().catch(() => {});
      } catch {
        audio = null;
      }
    },
    matchFound(matchId, locale) {
      if (alerted.includes(matchId)) return;
      alerted.push(matchId);
      if (alerted.length > REMEMBERED_MATCHES) alerted.shift();
      const settings = readMatchAlertSettings();
      if (settings.sound) {
        try {
          tone();
        } catch {
          // No sound; the screen still shows the match.
        }
      }
      if (settings.notify) notify(locale, settings.sound);
    },
  };
}

export function browserAlertEnvironment(): AlertEnvironment {
  return {
    userAgent: globalThis.navigator?.userAgent ?? "",
    maxTouchPoints: globalThis.navigator?.maxTouchPoints ?? 0,
    notificationApi: () =>
      (globalThis as { Notification?: NotificationApi }).Notification ?? undefined,
    createAudioContext: () => {
      const Context = (globalThis as { AudioContext?: new () => ToneContext }).AudioContext;
      return Context ? new Context() : null;
    },
    isHidden: () => document.visibilityState === "hidden",
    onVisible: (listener) => {
      const handler = () => {
        if (document.visibilityState === "visible") listener();
      };
      document.addEventListener("visibilitychange", handler);
      return () => document.removeEventListener("visibilitychange", handler);
    },
    focusWindow: () => window.focus(),
  };
}

let shared: MatchAlerts | null = null;

/** The page's match alerts. */
export function matchAlerts(): MatchAlerts {
  shared ??= createMatchAlerts(browserAlertEnvironment());
  return shared;
}

/** @internal Test seam only. */
export function resetMatchAlertsForTests(alerts: MatchAlerts | null = null): void {
  shared = alerts;
}
