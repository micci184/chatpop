import { type Context, Hono } from "hono";
import { z } from "zod";
import { TRANSLATION } from "../../config/translation";
import {
  type MATCH_LOCALES,
  TRANSLATION_MAX_LENGTH,
  TranslateRequestSchema,
  type TranslateResponse,
} from "../../shared/schemas";
import type { HttpErrorBody } from "../../shared/types";
import type { TranslationBudget } from "../durable-objects/translation-budget";
import type { AppBindings } from "../env";
import { errorCategory } from "../error-category";
import { isJsonContentType, readBoundedText } from "../http/body";
import { isEmergencyStopOn } from "../security/emergency-stop";
import { isAllowedOrigin } from "../security/origin";
import { readSession } from "../session";
import { TRANSLATION_BUDGET_NAME } from "../translation/budget";
import { isTranslationRunning } from "../translation/switch";

/**
 * `POST /api/translate` — translation of one received message on the server (TRANS-02, docs/protocol.md
 * "Translation API", docs/translation-plan.md §5). Used only when the browser cannot translate on the device,
 * and only when both people agreed (checked by the client: this route does not know which chat a text came
 * from, because it never calls the Matching Coordinator).
 *
 * Checked in order: same-origin `Origin` (403), JSON (415), emergency stop, `TRANSLATION_STOP` and a missing
 * `AI` binding (503), the session cookie (401), the body (400), the session's per-minute rate (429
 * `rate_limited`) and the service's daily cap (429 `capacity_reached`, the `TranslationBudget` DO). Then Workers
 * AI is called directly, with no AI Gateway, so no request or response is logged or cached anywhere.
 *
 * Nothing is stored or logged: not the text, the translation, the languages or the session. Failures log
 * `{event, category}` only.
 */
export const translateRoutes = new Hono<{ Bindings: AppBindings }>();

type Env = { Bindings: AppBindings };

/** A message is at most `messageMaxCodePoints` code points (≤ 4 bytes each) plus the JSON around it. */
const MAX_BODY_BYTES = 8 * 1024;

/** The model's language codes for the display languages (m2m100 has one Chinese, `zh`). */
const MODEL_LANGUAGE: Record<(typeof MATCH_LOCALES)[number], string> = {
  ja: "ja",
  en: "en",
  ko: "ko",
  "zh-Hans": "zh",
  "zh-Hant": "zh",
  es: "es",
  fr: "fr",
  th: "th",
};

const ModelOutputSchema = z.object({ translated_text: z.string() });

function fail(
  c: Context<Env>,
  error: HttpErrorBody["error"],
  status: 400 | 401 | 403 | 415 | 429 | 503,
) {
  return c.json({ error } satisfies HttpErrorBody, status);
}

translateRoutes.post("/", async (c) => {
  const request = c.req.raw;
  if (!isAllowedOrigin(request)) return fail(c, "forbidden_origin", 403);
  if (!isJsonContentType(c.req.header("Content-Type"))) {
    return fail(c, "unsupported_media_type", 415);
  }
  const ai = c.env.AI;
  if (isEmergencyStopOn(c.env) || !isTranslationRunning(c.env) || !ai) {
    return fail(c, "service_unavailable", 503);
  }
  const session = await readSession(request, c.env);
  if (!session) return fail(c, "session_invalid", 401);

  const text = await readBoundedText(request, MAX_BODY_BYTES);
  let body: unknown;
  try {
    body = text === null ? undefined : JSON.parse(text);
  } catch {
    body = undefined;
  }
  const parsed = TranslateRequestSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request", 400);
  const { text: message, source, target } = parsed.data;
  // The model has one Chinese: Simplified ↔ Traditional would ask it for zh → zh.
  if (MODEL_LANGUAGE[source] === MODEL_LANGUAGE[target]) return fail(c, "invalid_request", 400);

  let decision: Awaited<ReturnType<TranslationBudget["take"]>>;
  try {
    const budget = c.env.TRANSLATION_BUDGET.get(
      c.env.TRANSLATION_BUDGET.idFromName(TRANSLATION_BUDGET_NAME),
    );
    decision = await budget.take(session.sessionId);
  } catch (err) {
    console.error(
      JSON.stringify({ event: "translate_budget_failed", category: errorCategory(err) }),
    );
    return fail(c, "service_unavailable", 503);
  }
  if (decision !== "ok") return fail(c, decision, 429);

  let translation: string;
  try {
    const output = ModelOutputSchema.parse(
      await ai.run(TRANSLATION.model, {
        text: message,
        source_lang: MODEL_LANGUAGE[source],
        target_lang: MODEL_LANGUAGE[target],
      }),
    );
    translation = output.translated_text.trim();
  } catch (err) {
    console.error(JSON.stringify({ event: "translate_failed", category: errorCategory(err) }));
    return fail(c, "service_unavailable", 503);
  }
  if (translation.length === 0 || [...translation].length > TRANSLATION_MAX_LENGTH) {
    console.error(JSON.stringify({ event: "translate_failed", category: "unusable_output" }));
    return fail(c, "service_unavailable", 503);
  }
  return c.json({ translation } satisfies TranslateResponse, 200);
});
