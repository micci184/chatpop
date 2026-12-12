/**
 * Reads `EMERGENCY_STOP` of the live deployment from Wrangler's JSON output (I-28), for the deploy guard
 * (`scripts/deploy-guard-rules.ts`). Pure; the CLI (`scripts/live-emergency-stop.ts`) runs Wrangler.
 *
 * Only `on` / `off` / `unknown` ever leaves this module: Wrangler's output also names accounts, hosts
 * and ids, which must not reach the public workflow log.
 */

export type LiveEmergencyStop = "on" | "off" | "unknown";

/** Every value of `key` anywhere in `value` (Wrangler's JSON shapes differ between commands and versions). */
function collect(value: unknown, key: string, out: unknown[] = []): unknown[] {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, key, out);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === key) out.push(v);
      collect(v, key, out);
    }
  }
  return out;
}

/** Version ids serving traffic, from `wrangler deployments status --json`. */
export function deployedVersionIds(status: unknown): string[] {
  const ids = [...collect(status, "version_id"), ...collect(status, "versionId")];
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""))];
}

/** `EMERGENCY_STOP` of one version, from `wrangler versions view <id> --json`. */
export function versionEmergencyStop(version: unknown): string | undefined {
  const found: string[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (record.name === "EMERGENCY_STOP") {
        const text = record.text ?? record.value;
        if (typeof text === "string") found.push(text);
      }
      for (const child of Object.values(record)) visit(child);
    }
  };
  visit(version);
  return found[0];
}

/**
 * The live state across all versions serving traffic (a gradual deployment can serve two): `off` only if every
 * one of them is exactly `off`; anything else that was read is a stop (the Worker fails closed on unknown
 * values); nothing read at all is `unknown`.
 */
export function liveEmergencyStop(values: readonly (string | undefined)[]): LiveEmergencyStop {
  if (values.length === 0 || values.some((value) => value === undefined)) return "unknown";
  return values.every((value) => value === "off") ? "off" : "on";
}
