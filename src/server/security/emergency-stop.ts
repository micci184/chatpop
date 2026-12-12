/**
 * Emergency stop (I-20, protocol §9): refuse new sessions and connections and end every open one.
 *
 * The switch is the `EMERGENCY_STOP` Worker variable, so only someone who can change the Worker's
 * configuration (deploy rights on the Cloudflare account) can turn it on or off; no HTTP endpoint reads
 * or writes it. Operating it: docs/protocol.md §9.
 *
 * Values: `"off"` (or unset) runs the service; `"on"` stops it. Any other value is a configuration
 * mistake and also stops the service (fail closed), with a log line (category only).
 */
export interface EmergencyStopBindings {
  readonly EMERGENCY_STOP?: string;
}

/** The misconfiguration is logged once per isolate, not on every request. */
let misconfigurationLogged = false;

/**
 * Forget that the misconfiguration was logged, so the next misconfigured read logs again.
 *
 * @internal Test seam only: lets a log audit assert the line deterministically in an isolate where an
 * earlier test already triggered it.
 */
export function resetEmergencyStopLogForTests(): void {
  misconfigurationLogged = false;
}

export function isEmergencyStopOn(env: EmergencyStopBindings): boolean {
  const value = env.EMERGENCY_STOP;
  if (value === undefined || value === "off") return false;
  if (value !== "on" && !misconfigurationLogged) {
    misconfigurationLogged = true;
    console.error(
      JSON.stringify({ event: "emergency_stop_misconfigured", category: "unknown_value" }),
    );
  }
  return true;
}
