import { z } from "zod";
import { describeIssues } from "./validation";

/**
 * Translation of received messages (TRANS-02, docs/translation-plan.md, approved in #165): the limits of the
 * server path. The browser translates on the device where it can (Chrome's Translator API) and calls
 * `POST /api/translate` (Workers AI) otherwise.
 *
 * The deployed service can stop the server path alone with the `TRANSLATION_STOP` Worker variable, and it runs
 * only once the operator has added the Workers AI binding `AI` (docs/deployment.md). This module is
 * runtime-agnostic: it is compiled into both the SPA and the Worker, and checked when it loads, like `LIMITS`.
 */
export const TranslationConfigSchema = z.strictObject({
  /** The Workers AI translation model. */
  model: z.literal("@cf/meta/m2m100-1.2b"),
  /**
   * Server translations per UTC day for the whole service (operator decision 2: 3,000, within the free
   * allocation of 10,000 neurons per day). Counted by the `TranslationBudget` Durable Object.
   */
  dailyCap: z.int().min(1).max(1_000_000),
  /** Server translations one session may ask for per minute. */
  perSessionPerMinute: z.int().min(1).max(600),
  /** After a refused or failed server translation, the browser waits this long before asking again. */
  clientBackoffMs: z
    .int()
    .min(1_000)
    .max(10 * 60_000),
});

export type TranslationConfig = z.infer<typeof TranslationConfigSchema>;

export function defineTranslation(value: TranslationConfig): TranslationConfig {
  const parsed = TranslationConfigSchema.safeParse(value);
  if (!parsed.success) throw new Error(`Invalid TRANSLATION: ${describeIssues(parsed.error)}`);
  return Object.freeze(parsed.data);
}

export const TRANSLATION: TranslationConfig = defineTranslation({
  model: "@cf/meta/m2m100-1.2b",
  dailyCap: 3_000,
  perSessionPerMinute: 30,
  clientBackoffMs: 30_000,
});
