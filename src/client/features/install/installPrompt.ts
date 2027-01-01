import { BROWSER_STORAGE } from "../../lib/browserStorage";
import { createDeviceSetting } from "../../lib/deviceSetting";
/**
 * Install guidance state (PWA-01): which kind of "add to home screen" help this browser can get, or none.
 *
 * - `prompt`: Chromium fired `beforeinstallprompt`; the event is kept so a button can open the browser's
 *   own install dialog.
 * - `ios`: Safari on iPhone / iPad, which has no prompt event; the help is the "Share → Add to Home
 *   Screen" steps.
 * - `none`: already running installed, dismissed by the user, or a browser with neither.
 *
 * The listener is registered when this module loads (imported by `main.tsx`), because Chromium may fire
 * the event before React mounts. The dismissal is one LocalStorage flag; nothing else is stored.
 */

export type InstallKind = "prompt" | "ios" | "none";

/** Chromium's `beforeinstallprompt` event (not in the DOM typings). */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export const INSTALL_DISMISSED_KEY = BROWSER_STORAGE.installHint.key;

/** Stored as the plain text "dismissed"; anything else reads as not dismissed. */
const dismissedSetting = createDeviceSetting<boolean>({
  key: INSTALL_DISMISSED_KEY,
  fallback: false,
  decode: (raw) => raw === "dismissed",
  encode: () => "dismissed",
});

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
// Dismissed here or in another tab.
dismissedSetting.subscribe(notify);

/** Running as an installed app (any platform), so no guidance is needed. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
}

/**
 * Safari on iPhone / iPad (iPadOS reports a Mac with touch). Other iOS browsers and in-app browsers are
 * left out: their menus differ, and some cannot add to the home screen at all.
 */
export function isIosSafari(userAgent: string, maxTouchPoints: number): boolean {
  const ios =
    /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  return (
    ios &&
    /Safari\//.test(userAgent) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|YaBrowser|Line\/|Instagram|FBAN|FBAV|Twitter/.test(userAgent)
  );
}

export function installKind(): InstallKind {
  if (installed || dismissedSetting.read() || isStandalone()) return "none";
  if (deferred) return "prompt";
  if (
    typeof navigator !== "undefined" &&
    isIosSafari(navigator.userAgent, navigator.maxTouchPoints)
  ) {
    return "ios";
  }
  return "none";
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Opens the browser's install dialog; the guidance goes away when the app is installed. */
export async function promptInstall(): Promise<void> {
  const event = deferred;
  if (!event) return;
  deferred = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === "accepted") installed = true;
  notify();
}

/** Hides the guidance on this device for good. */
export function dismissInstall(): void {
  // Kept on this device; if storage is blocked, hidden for this page only.
  dismissedSetting.set(true);
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Keep the browser's own mini bar away; the top page offers the button instead.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    notify();
  });
}

/** Test seam: forget the kept event, the installed state and the in-memory dismissal. */
export function resetInstallForTests(event: BeforeInstallPromptEvent | null = null): void {
  deferred = event;
  installed = false;
  dismissedSetting.resetForTests();
  notify();
}
