import { z } from "zod";
import { describeIssues } from "./validation";

/**
 * POP Passport (PASS-02, docs/pop-passport-plan.md): the build switch.
 *
 * - `enabled`: when `false`, the SPA sends no Passport flags with `queue.join` (and, from PASS-04, shows no
 *   entry to Passport), and the server ignores the flags and issues no stamp. Chat is unaffected either way.
 *
 * - `backup`: limits of the optional server backup (PASS-03).
 *
 * The deployed service can also stop Passport alone, without a new build, with the `PASSPORT_STOP` Worker
 * variable (docs/operations.md). This module must stay runtime-agnostic: it is compiled into both the SPA and
 * the Worker, and is checked when it loads, like `LIMITS`.
 */
const DAY = 24 * 60 * 60_000;

/** Whole milliseconds within `[min, max]`. */
function ms(min: number, max: number) {
  return z.int().min(min).max(max);
}

export const PassportConfigSchema = z.strictObject({
  enabled: z.boolean(),
  /** Optional server backup (PASS-03, plan §5–§7). Its bounds keep D1 small and the credentials short-lived. */
  backup: z.strictObject({
    /** Lifetime of a device's sync token; renewed once less than half of it is left (Q5: 180 days). */
    syncTokenTtlMs: ms(DAY, 400 * DAY),
    /** A backup unused this long is deleted (Q6: 24 months). Must outlive a sync token. */
    retentionMs: ms(30 * DAY, 3 * 366 * DAY),
    /** Signed-in devices per backup; signing in one more replaces the oldest. */
    maxDevices: z.int().min(1).max(50),
    /** Stored backups in total; creating one more is refused (`capacity_reached`). */
    maxPassports: z.int().min(1).max(10_000_000),
    /** Rows deleted per purge step (expired tokens, then unused backups), run on create and restore. */
    purgeBatch: z.int().min(1).max(500),
  }),
});

export type PassportConfig = z.infer<typeof PassportConfigSchema>;

export function definePassport(value: PassportConfig): PassportConfig {
  const parsed = PassportConfigSchema.superRefine((config, ctx) => {
    if (config.backup.retentionMs <= config.backup.syncTokenTtlMs) {
      ctx.addIssue({
        code: "custom",
        path: ["backup", "retentionMs"],
        message: "must be longer than syncTokenTtlMs",
      });
    }
  }).safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid PASSPORT: ${describeIssues(parsed.error)}`);
  }
  return Object.freeze({ ...parsed.data, backup: Object.freeze(parsed.data.backup) });
}

/** On in this repository (operator decision Q10: on once built). */
export const PASSPORT: PassportConfig = definePassport({
  enabled: true,
  backup: {
    syncTokenTtlMs: 180 * DAY,
    retentionMs: 730 * DAY,
    maxDevices: 10,
    maxPassports: 100_000,
    purgeBatch: 50,
  },
});
