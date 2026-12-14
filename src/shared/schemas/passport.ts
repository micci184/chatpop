import { z } from "zod";
import { LIMITS } from "../../config/limits";
import { COUNTRY_CODES } from "../geo";
import { RECOVERY_PHRASE_INPUT_MAX_LENGTH, StampSchema } from "../passport";
import { NicknameSchema } from "./profile";

/**
 * Passport backup API (`/api/passport`, PASS-03, docs/protocol.md "Passport backup API"). Same origin, JSON.
 * The sync token travels only in its HttpOnly cookie; the recovery phrase only in the bodies below. No body
 * carries a Passport id: the server finds the backup from a credential.
 */

/** At most one stamp per country. Each one is verified by the server; invalid ones are left out. */
export const PassportStampListSchema = z.array(StampSchema).max(COUNTRY_CODES.length);

const TurnstileTokenSchema = z.string().min(1).max(LIMITS.turnstileTokenMaxLength);

/** `POST /api/passport`: turn the backup on with this device's collection. */
export const PassportCreateRequestSchema = z.strictObject({
  turnstileToken: TurnstileTokenSchema,
  stamps: PassportStampListSchema,
  nickname: NicknameSchema.optional(),
});

/** `PATCH /api/passport`: merge stamps and / or set (`string`) or clear (`null`) the nickname. */
export const PassportUpdateRequestSchema = z
  .strictObject({
    stamps: PassportStampListSchema.optional(),
    nickname: NicknameSchema.nullable().optional(),
  })
  .refine((body) => body.stamps !== undefined || body.nickname !== undefined, "empty update");

/** `POST /api/passport/restore`: sign this device in with the phrase and merge its stamps. */
export const PassportRestoreRequestSchema = z.strictObject({
  turnstileToken: TurnstileTokenSchema,
  phrase: z.string().min(1).max(RECOVERY_PHRASE_INPUT_MAX_LENGTH),
  stamps: PassportStampListSchema,
});

/** The backup as the server holds it: the nickname and one freshly signed stamp per stored country. */
export const PassportStateSchema = z.strictObject({
  nickname: NicknameSchema.nullable(),
  stamps: PassportStampListSchema,
});

/** `GET` / `PATCH /api/passport` and `POST /api/passport/restore` (200). */
export const PassportStateResponseSchema = z.strictObject({
  passport: PassportStateSchema,
});

/** `POST /api/passport` (201) and `POST /api/passport/recovery` (200): the phrase, shown once. */
export const PassportPhraseResponseSchema = z.strictObject({
  phrase: z.string(),
  passport: PassportStateSchema,
});
