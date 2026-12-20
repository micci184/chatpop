import { z } from "zod";
import { COUNTRY_CODES, isSubdivisionOf } from "../geo";
import { codePointLength, FORBIDDEN_TEXT_CHARS, isNoncharacter, VISIBLE_TEXT_CHAR } from "./common";

/**
 * The optional profile a user may give on the top screen (docs/protocol.md "Profile"). Every field is
 * optional, and the chat starts without any of them. The server keeps the profile only while the
 * connection waits, hands it to the partner in `match.found`, and never logs, stores or matches on it.
 */

export const NICKNAME_MAX_CODE_POINTS = 16;

/**
 * Age groups. No group under 20 is offered on purpose: telling strangers that one is a minor invites
 * grooming, and the age policy itself is the operator's decision (docs/legal-review.md).
 */
export const AGE_GROUPS = ["20s", "30s", "40s", "50plus"] as const;

/**
 * Countries / regions: every current ISO 3166-1 alpha-2 code (GEO-01, `src/shared/geo`), plus `other`.
 * Names are localized on the client.
 */
export const REGIONS = [...COUNTRY_CODES, "other"] as const;

/**
 * Display languages a client may report with `queue.join` (`locale`, MATCH-01). Only a matching hint:
 * a partner with the same display language is preferred when one is waiting, never required, and the
 * value is never shown to the partner, stored or logged (docs/feature-expansion-plan.md §3).
 */
export const MATCH_LOCALES = ["ja", "en", "ko", "zh-Hans", "zh-Hant", "es", "fr", "th"] as const;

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
export const MatchLocaleSchema = z.enum(MATCH_LOCALES);

/**
 * A main subdivision (ISO 3166-2, e.g. `JP-47`). Its shape only: that it belongs to the profile's
 * `region` is checked by `ProfileSchema` (GEO-02).
 */
export const SubdivisionSchema = z.string().regex(/^[A-Z]{2}-[A-Z0-9]{1,3}$/);

/** The profile's fields without the cross-field check; for schemas that extend it (old attachments). */
export const ProfileObjectSchema = z.strictObject({
  nickname: NicknameSchema.optional(),
  ageGroup: AgeGroupSchema.optional(),
  region: RegionSchema.optional(),
  subdivision: SubdivisionSchema.optional(),
  /**
   * The sender's consent to machine translation (TRANS-02, protocol v12): "my messages may be translated for my
   * partner". Present only as `true`; absent means no. Handed to the partner in `match.found{partner}` like the
   * rest of the profile; the partner's client translates only when it is there and its own switch is on.
   */
  allowTranslation: z.literal(true).optional(),
});

/**
 * The profile. A `subdivision` needs a `region` it belongs to (`isSubdivisionOf`): none for `other` or a
 * country without subdivision data; any other pair is invalid (`invalid_event`).
 */
export const ProfileSchema = ProfileObjectSchema.superRefine((profile, ctx) => {
  if (profile.subdivision === undefined) return;
  if (profile.region === undefined || !isSubdivisionOf(profile.region, profile.subdivision)) {
    ctx.addIssue({
      code: "custom",
      path: ["subdivision"],
      message: "subdivision does not belong to region",
    });
  }
});

export type Profile = z.infer<typeof ProfileSchema>;
export type AgeGroup = z.infer<typeof AgeGroupSchema>;
export type Region = z.infer<typeof RegionSchema>;
export type Subdivision = z.infer<typeof SubdivisionSchema>;
export type MatchLocale = z.infer<typeof MatchLocaleSchema>;
