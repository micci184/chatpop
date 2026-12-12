import { z } from "zod";
import { codePointLength, FORBIDDEN_TEXT_CHARS, isNoncharacter, VISIBLE_TEXT_CHAR } from "./common";

/**
 * The optional profile a user may give on the top screen (docs/protocol.md "Profile"). Every field is
 * optional, and the chat starts without any of them. The server keeps the profile only while the
 * connection waits, uses `language` to pick a partner, hands the profile to the partner in
 * `match.found`, and never logs or stores it.
 */

export const NICKNAME_MAX_CODE_POINTS = 16;

/**
 * Age groups. No group under 20 is offered on purpose: telling strangers that one is a minor invites
 * grooming, and the age policy itself is the operator's decision (docs/legal-review.md).
 */
export const AGE_GROUPS = ["20s", "30s", "40s", "50plus"] as const;

/** Countries / regions (ISO 3166-1 alpha-2), plus `other`. Names are localized on the client. */
export const REGIONS = [
  "JP",
  "US",
  "GB",
  "CA",
  "AU",
  "KR",
  "TW",
  "HK",
  "CN",
  "SG",
  "PH",
  "TH",
  "VN",
  "ID",
  "IN",
  "DE",
  "FR",
  "ES",
  "BR",
  "other",
] as const;

/** Conversation languages (BCP 47 primary tags). Two users who both chose one are matched only if equal. */
export const CONVERSATION_LANGUAGES = ["ja", "en", "ko", "zh", "es"] as const;

/**
 * Nickname: 1–16 code points of single-line text, no surrounding whitespace, at least one visible
 * character, none of the characters chat text forbids. Shown to the partner as plain text.
 */
export function isValidNickname(value: string): boolean {
  if (value.length > NICKNAME_MAX_CODE_POINTS * 2) return false;
  if (codePointLength(value) > NICKNAME_MAX_CODE_POINTS) return false;
  if (value !== value.trim() || /[\r\n\t]/.test(value)) return false;
  if (FORBIDDEN_TEXT_CHARS.test(value)) return false;
  for (const ch of value) if (isNoncharacter(ch.codePointAt(0) ?? 0)) return false;
  if (/[\u{E0000}-\u{E007F}]/u.test(value)) return false;
  return VISIBLE_TEXT_CHAR.test(value);
}

export const NicknameSchema = z.string().refine(isValidNickname, "invalid nickname");
export const AgeGroupSchema = z.enum(AGE_GROUPS);
export const RegionSchema = z.enum(REGIONS);
export const ConversationLanguageSchema = z.enum(CONVERSATION_LANGUAGES);

export const ProfileSchema = z.strictObject({
  nickname: NicknameSchema.optional(),
  ageGroup: AgeGroupSchema.optional(),
  region: RegionSchema.optional(),
  language: ConversationLanguageSchema.optional(),
});

export type Profile = z.infer<typeof ProfileSchema>;
export type AgeGroup = z.infer<typeof AgeGroupSchema>;
export type Region = z.infer<typeof RegionSchema>;
export type ConversationLanguage = z.infer<typeof ConversationLanguageSchema>;
