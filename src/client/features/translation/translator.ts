import { TRANSLATION } from "../../../config/translation";
import { API_PATHS } from "../../../shared/protocol";
import { TranslateResponseSchema } from "../../../shared/schemas";
import type { Locale } from "../../i18n/locale";
import { detectLanguage } from "./detect";

/**
 * Translating one received message (TRANS-02, docs/translation-plan.md §3–§6): find its language, leave it
 * alone when it is already the reader's or unknown, translate on the device where Chrome can, and ask the
 * server (`POST /api/translate`, Workers AI) otherwise. Any failure leaves the original. Nothing is stored or
 * logged; the text goes nowhere but the device's translator or our own Worker.
 */

export type TranslationOutcome =
  | { readonly kind: "translated"; readonly text: string }
  /** Already in the reader's language, or the language is unknown: shown as it is, with no note. */
  | { readonly kind: "skipped" }
  | { readonly kind: "failed" };

/** Test seams: the browser and network APIs translation uses. */
export interface TranslationEnvironment {
  /** The message's language from the device (Chrome's Language Detector), or `null` to use `detectLanguage`. */
  detect: (text: string) => Promise<Locale | null>;
  /** The device's translation, or `null` when the device cannot translate this pair now. */
  onDevice: (text: string, source: Locale, target: Locale) => Promise<string | null>;
  /** The server's translation; throws on any refusal or failure. */
  server: (text: string, source: Locale, target: Locale) => Promise<string>;
  now: () => number;
}

/** Until when the server is not asked again after a refusal or failure (shared by the page). */
let serverBlockedUntil = 0;

/** @internal Test seam only. */
export function resetTranslatorForTests(): void {
  serverBlockedUntil = 0;
  translators.clear();
}

export async function translateMessage(
  text: string,
  target: Locale,
  env: TranslationEnvironment,
): Promise<TranslationOutcome> {
  let source: Locale | null;
  try {
    source = (await env.detect(text)) ?? detectLanguage(text);
  } catch {
    source = detectLanguage(text);
  }
  if (source === null || source === target) return { kind: "skipped" };
  try {
    const local = await env.onDevice(text, source, target);
    if (local !== null && local.trim() !== "") return { kind: "translated", text: local };
  } catch {
    // The device could not do it after all: try the server.
  }
  // The server's model has one Chinese: a message in the other Chinese script is left as it is.
  if (source.startsWith("zh-") && target.startsWith("zh-")) return { kind: "skipped" };
  if (env.now() < serverBlockedUntil) return { kind: "failed" };
  try {
    return { kind: "translated", text: await env.server(text, source, target) };
  } catch {
    serverBlockedUntil = env.now() + TRANSLATION.clientBackoffMs;
    return { kind: "failed" };
  }
}

/* ----- The browser's environment ----- */

/** Chrome's language codes for the display languages (its Simplified Chinese is `zh`). */
const CHROME_LANGUAGE: Record<Locale, string> = {
  ja: "ja",
  en: "en",
  ko: "ko",
  "zh-Hans": "zh",
  "zh-Hant": "zh-Hant",
  es: "es",
  fr: "fr",
  th: "th",
};

interface ChromeTranslator {
  translate(text: string): Promise<string>;
}
interface ChromeTranslatorFactory {
  availability(options: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(options: { sourceLanguage: string; targetLanguage: string }): Promise<ChromeTranslator>;
}
interface ChromeLanguageDetector {
  detect(text: string): Promise<{ detectedLanguage: string; confidence: number }[]>;
}
interface ChromeLanguageDetectorFactory {
  availability(): Promise<string>;
  create(): Promise<ChromeLanguageDetector>;
}

const translators = new Map<string, Promise<ChromeTranslator>>();
let detector: Promise<ChromeLanguageDetector | null> | null = null;

function chromeGlobal<T>(name: "Translator" | "LanguageDetector"): T | undefined {
  return (globalThis as Record<string, unknown>)[name] as T | undefined;
}

async function detectOnDevice(text: string): Promise<Locale | null> {
  const factory = chromeGlobal<ChromeLanguageDetectorFactory>("LanguageDetector");
  if (!factory) return null;
  detector ??= factory
    .availability()
    .then((state) => (state === "available" ? factory.create() : null))
    .catch(() => null);
  const instance = await detector;
  if (!instance) return null;
  const [best] = await instance.detect(text);
  if (!best || best.confidence < 0.5) return null;
  const code = best.detectedLanguage;
  // Chinese: the detector says `zh` (or `zh-Hant`); tell the scripts apart from the characters.
  if (code === "zh" || code.startsWith("zh-")) return detectLanguage(text) ?? "zh-Hans";
  const match = (Object.keys(CHROME_LANGUAGE) as Locale[]).find((l) => CHROME_LANGUAGE[l] === code);
  return match ?? null;
}

async function translateOnDevice(text: string, source: Locale, target: Locale) {
  const factory = chromeGlobal<ChromeTranslatorFactory>("Translator");
  if (!factory) return null;
  const options = {
    sourceLanguage: CHROME_LANGUAGE[source],
    targetLanguage: CHROME_LANGUAGE[target],
  };
  const key = `${options.sourceLanguage}>${options.targetLanguage}`;
  let translator = translators.get(key);
  if (!translator) {
    // Only a pair the device already has: no language pack is downloaded behind the reader's back.
    if ((await factory.availability(options)) !== "available") return null;
    translator = factory.create(options);
    translators.set(key, translator);
    translator.catch(() => translators.delete(key));
  }
  return (await translator).translate(text);
}

async function translateOnServer(text: string, source: Locale, target: Locale) {
  const response = await fetch(API_PATHS.translate, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, source, target }),
  });
  if (!response.ok) throw new Error(`translate ${response.status}`);
  return TranslateResponseSchema.parse(await response.json()).translation;
}

export function browserTranslationEnvironment(): TranslationEnvironment {
  return {
    detect: (text) => detectOnDevice(text).catch(() => null),
    onDevice: translateOnDevice,
    server: translateOnServer,
    now: () => Date.now(),
  };
}
