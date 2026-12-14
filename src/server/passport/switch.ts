import { PASSPORT } from "../../config/passport";

/**
 * Whether POP Passport runs on this server (PASS-02): the build switch `PASSPORT.enabled`
 * (`src/config/passport.ts`) and the `PASSPORT_STOP` Worker variable, which stops Passport alone without
 * touching chat (docs/operations.md). While Passport does not run, the Worker forwards no connection country
 * and the Coordinator ignores the join flags and issues no stamp.
 *
 * `PASSPORT_STOP` values: `"off"` (or unset) runs Passport, `"on"` stops it. Any other value is a
 * configuration mistake and also stops it (fail closed), with a log line (category only).
 */
export interface PassportStopBindings {
  readonly PASSPORT_STOP?: string;
}

let misconfigurationLogged = false;

/** @internal Test seam only: log the misconfiguration again on the next read. */
export function resetPassportStopLogForTests(): void {
  misconfigurationLogged = false;
}

export function isPassportRunning(
  env: PassportStopBindings,
  enabled: boolean = PASSPORT.enabled,
): boolean {
  if (!enabled) return false;
  const value = env.PASSPORT_STOP;
  if (value === undefined || value === "off") return true;
  if (value !== "on" && !misconfigurationLogged) {
    misconfigurationLogged = true;
    console.error(
      JSON.stringify({ event: "passport_stop_misconfigured", category: "unknown_value" }),
    );
  }
  return false;
}
