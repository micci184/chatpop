import { useSyncExternalStore } from "react";
import { z } from "zod";
import { THEME, type ThemeId } from "../../../config/theme";
import { BROWSER_STORAGE } from "../../lib/browserStorage";
import { createDeviceSetting, jsonRecord } from "../../lib/deviceSetting";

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

const choiceSetting = createDeviceSetting<ThemeChoice>({
  key: THEME_STORAGE_KEY,
  fallback: DEFAULT_THEME,
  ...jsonRecord(
    z
      .object({ v: z.literal(1), theme: z.enum(THEME_CHOICES as [ThemeChoice, ...ThemeChoice[]]) })
      .transform(({ theme }) => theme),
    (theme) => ({ v: 1, theme }),
  ),
});

export const parseThemeChoice = choiceSetting.parse;
export const readThemeChoice = choiceSetting.read;
export const setThemeChoice = choiceSetting.set;
export const useThemeChoice = choiceSetting.useValue;

/** The theme a choice shows: "device" follows the device's light / dark setting. */
export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ThemeId {
  if (choice !== "device") return choice;
  return prefersDark ? THEME.deviceDark : DEFAULT_THEME;
}

export function themeScheme(theme: ThemeId): "light" | "dark" {
  return THEME.themes.find((entry) => entry.id === theme)?.scheme ?? "light";
}

function prefersDark(): boolean {
  try {
    return globalThis.matchMedia?.(DARK_QUERY).matches ?? false;
  } catch {
    return false;
  }
}

let resolved: ThemeId | null = null;
const listeners = new Set<() => void>();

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

// A new choice, here or in another tab, is applied at once.
choiceSetting.subscribe(update);

let watching = false;

/**
 * Keeps the page in step with the device switching light / dark (for "device"); a choice made in another tab
 * arrives through the stored setting. Called once when the app starts; safe to call again.
 */
export function watchTheme(): void {
  if (watching) return;
  watching = true;
  try {
    globalThis.matchMedia?.(DARK_QUERY).addEventListener("change", update);
  } catch {
    // No media queries: "device" stays on the default theme.
  }
  update();
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The theme on screen now, for components. */
export function useResolvedTheme(): ThemeId {
  return useSyncExternalStore(subscribeTheme, readResolvedTheme, readResolvedTheme);
}

/** @internal Test seam only: forget the in-memory state so the next read comes from storage. */
export function resetThemeForTests(): void {
  choiceSetting.resetForTests();
  resolved = null;
}
