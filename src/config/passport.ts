import { z } from "zod";
import { describeIssues } from "./validation";

/**
 * POP Passport (PASS-02, docs/pop-passport-plan.md): the build switch.
 *
 * - `enabled`: when `false`, the SPA sends no Passport flags with `queue.join` (and, from PASS-04, shows no
 *   entry to Passport), and the server ignores the flags and issues no stamp. Chat is unaffected either way.
 *
 * The deployed service can also stop Passport alone, without a new build, with the `PASSPORT_STOP` Worker
 * variable (docs/operations.md). This module must stay runtime-agnostic: it is compiled into both the SPA and
 * the Worker, and is checked when it loads, like `LIMITS`.
 */
export const PassportConfigSchema = z.strictObject({
  enabled: z.boolean(),
});

export type PassportConfig = z.infer<typeof PassportConfigSchema>;

export function definePassport(value: PassportConfig): PassportConfig {
  const parsed = PassportConfigSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid PASSPORT: ${describeIssues(parsed.error)}`);
  }
  return Object.freeze(parsed.data);
}

/** On in this repository (operator decision Q10: on once built). */
export const PASSPORT: PassportConfig = definePassport({ enabled: true });
