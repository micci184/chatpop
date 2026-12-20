/**
 * Whether the server translation path runs (TRANS-02): the `TRANSLATION_STOP` Worker variable stops it alone,
 * without touching chat (docs/operations.md). Values: `"off"` (or unset) runs it, `"on"` stops it; any other
 * value is a configuration mistake and also stops it (fail closed), with a log line (category only).
 * Translation on the device (in the browser) needs no server and is not affected.
 */
export interface TranslationStopBindings {
  readonly TRANSLATION_STOP?: string;
}

let misconfigurationLogged = false;

/** @internal Test seam only: log the misconfiguration again on the next read. */
export function resetTranslationStopLogForTests(): void {
  misconfigurationLogged = false;
}

export function isTranslationRunning(env: TranslationStopBindings): boolean {
  const value = env.TRANSLATION_STOP;
  if (value === undefined || value === "off") return true;
  if (value !== "on" && !misconfigurationLogged) {
    misconfigurationLogged = true;
    console.error(
      JSON.stringify({ event: "translation_stop_misconfigured", category: "unknown_value" }),
    );
  }
  return false;
}
