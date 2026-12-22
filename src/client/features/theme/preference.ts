import { THEME, type ThemeId } from "../../../config/theme";
import { BROWSER_STORAGE } from "../../lib/browserStorage";

/**
 * The color theme chosen on this device (THEME-01), kept in `localStorage` only: one of `THEME.themes` or
 * "device" (follow the device's light / dark setting). The default theme (Acid Green) is the default choice;
 * corrupt or unknown data reads as it. /assets/theme-init.js applies the same choice before the first paint;
 * this module keeps it applied while the page runs (a new choice, another tab, the device switching to dark).
 */
export const THEME_STORAGE_KEY = BROWSER_STORAGE.theme.key;

export type ThemeChoice = ThemeId | "device";

export const DEFAULT_THEME: ThemeId = THEME.themes[0].id;
export const THEME_IDS: readonly ThemeId[] = THEME.themes.map((theme) => theme.id);
export const THEME_CHOICES: readonly ThemeChoice[] = ["device", ...THEME_IDS];

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function parseThemeChoice(raw: string | null): ThemeChoice {
  if (raw === null) return DEFAULT_THEME;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return DEFAULT_THEME;
    const { v, theme } = value as Record<string, unknown>;
    if (v !== 1) return DEFAULT_THEME;
    return (THEME_CHOICES as readonly unknown[]).includes(theme)
      ? (theme as ThemeChoice)
      : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** The theme a choice shows: "device" follows the device's light / dark setting. */
export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ThemeId {
  if (choice !== "device") return choice;
  return prefersDark ? THEME.deviceDark : DEFAULT_THEME;
}

export function themeScheme(theme: ThemeId): "light" | "dark" {
  return THEME.themes.find((entry) => entry.id === theme)?.scheme ?? "light";
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

function prefersDark(): boolean {
  try {
    return globalThis.matchMedia?.(DARK_QUERY).matches ?? false;
  } catch {
    return false;
  }
}

let choice: ThemeChoice | null = null;
let resolved: ThemeId | null = null;
const listeners = new Set<() => void>();

export function readThemeChoice(): ThemeChoice {
  if (choice === null) {
    let raw: string | null = null;
    try {
      raw = storage()?.getItem(THEME_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
    choice = parseThemeChoice(raw);
  }
  return choice;
}

/** The theme on screen now. */
export function readResolvedTheme(): ThemeId {
  if (resolved === null) resolved = resolveTheme(readThemeChoice(), prefersDark());
  return resolved;
}

/** Puts a theme on the page: `data-theme` on `<html>` (none for the default) and the theme-color meta. */
export function applyTheme(theme: ThemeId, doc: Document = document): void {
  const root = doc.documentElement;
  if (theme === DEFAULT_THEME) root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  const meta = doc.querySelector('meta[name="theme-color"]');
  const view = doc.defaultView;
  const background = view?.getComputedStyle(root).getPropertyValue("--color-background").trim();
  if (meta && background) meta.setAttribute("content", background);
}

function update(): void {
  const next = resolveTheme(readThemeChoice(), prefersDark());
  if (next !== resolved) {
    resolved = next;
    applyTheme(next);
  }
  for (const listener of listeners) listener();
}

export function setThemeChoice(next: ThemeChoice): void {
  choice = next;
  try {
    storage()?.setItem(THEME_STORAGE_KEY, JSON.stringify({ v: 1, theme: next }));
  } catch {
    // Not persisted; the choice still applies to this page.
  }
  update();
}

let watching = false;

/**
 * Keeps the page in step: the device switching light / dark (for "device") and a choice made in another tab.
 * Called once when the app starts; safe to call again.
 */
export function watchTheme(): void {
  if (watching) return;
  watching = true;
  try {
    globalThis.matchMedia?.(DARK_QUERY).addEventListener("change", update);
  } catch {
    // No media queries: "device" stays on the default theme.
  }
  globalThis.addEventListener?.("storage", (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    choice = parseThemeChoice(event.newValue);
    update();
  });
  update();
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** @internal Test seam only: forget the in-memory state so the next read comes from storage. */
export function resetThemeForTests(): void {
  choice = null;
  resolved = null;
}
