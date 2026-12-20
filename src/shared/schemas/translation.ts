import { z } from "zod";
import { LIMITS } from "../../config/limits";
import { MessageTextSchema } from "./common";
import { MatchLocaleSchema } from "./profile";

/**
 * `POST /api/translate` (TRANS-02, docs/protocol.md "Translation API"). Same origin, JSON, session cookie.
 * The text is one received message, so it passes the same rules as `chat.send`; the languages are display
 * languages. Nothing else: no match, partner or session id.
 */
export const TranslateRequestSchema = z
  .strictObject({
    text: MessageTextSchema,
    source: MatchLocaleSchema,
    target: MatchLocaleSchema,
  })
  .refine((request) => request.source !== request.target, "source and target must differ");

export type TranslateRequest = z.infer<typeof TranslateRequestSchema>;

/** Longest translation passed on: a few times the longest message, as text grows in some languages. */
export const TRANSLATION_MAX_LENGTH = LIMITS.messageMaxCodePoints * 8;

/** `POST /api/translate` (200). */
export const TranslateResponseSchema = z.strictObject({
  translation: z.string().min(1).max(TRANSLATION_MAX_LENGTH),
});

export type TranslateResponse = z.infer<typeof TranslateResponseSchema>;
