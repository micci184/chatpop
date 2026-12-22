import { BROWSER_STORAGE } from "../../lib/browserStorage";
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

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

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

function dismissed(): boolean {
  try {
    return storage()?.getItem(INSTALL_DISMISSED_KEY) === "dismissed";
  } catch {
    return false;
  }
}

export function installKind(): InstallKind {
  if (installed || dismissed() || isStandalone()) return "none";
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
  try {
    storage()?.setItem(INSTALL_DISMISSED_KEY, "dismissed");
  } catch {
    // Storage blocked: hidden for this page only.
    installed = true;
  }
  notify();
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

/** Test seam: forget the kept event and the installed state. */
export function resetInstallForTests(event: BeforeInstallPromptEvent | null = null): void {
  deferred = event;
  installed = false;
  notify();
}
