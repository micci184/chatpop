import { z } from "zod";
import { describeIssues } from "./validation";

/**
 * Opening hours (HOURS-01): the daily window in which new chats start, or `null` for always open.
 *
 * A small service spreads its visitors over the whole day, so two people are rarely there at the same
 * moment; a short daily window gathers them. Outside the window the server refuses `queue.join`
 * (`closed`, docs/protocol.md) and the landing page shows when the service opens. Chats in progress and
 * connections already waiting are not ended at closing time.
 *
 * - `utcOffsetMinutes`: the fixed offset of the clock the times are written in (Japan: `540`). No
 *   daylight-saving rules: an operator in a region with DST adjusts the offset twice a year.
 * - `opens` / `closes`: `HH:MM` in that clock. `closes` earlier than `opens` means the window runs past
 *   midnight (`22:00`–`02:00`). The two must differ; use `null` for always open.
 *
 * This module must stay runtime-agnostic (no DOM or Workers-only APIs): it is compiled into both the SPA
 * and the Worker. The value is checked when the module loads, like `LIMITS`.
 */
const TIME = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;

export const OpeningHoursSchema = z
  .strictObject({
    utcOffsetMinutes: z
      .int()
      .min(-12 * 60)
      .max(14 * 60),
    opens: z.string().regex(TIME, "must be HH:MM"),
    closes: z.string().regex(TIME, "must be HH:MM"),
  })
  .refine((hours) => hours.opens !== hours.closes, {
    path: ["closes"],
    message: "must differ from opens (use null for always open)",
  })
  .nullable();

export type OpeningHours = z.infer<typeof OpeningHoursSchema>;

export function defineOpeningHours(value: OpeningHours): OpeningHours {
  const parsed = OpeningHoursSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid OPENING_HOURS: ${describeIssues(parsed.error)}`);
  }
  return parsed.data === null ? null : Object.freeze(parsed.data);
}

/**
 * Always open in this repository. For a daily window, e.g. 21:00–23:00 in Japan:
 * `{ utcOffsetMinutes: 540, opens: "21:00", closes: "23:00" }`.
 */
export const OPENING_HOURS: OpeningHours = defineOpeningHours(null);
