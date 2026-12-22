import { z } from "zod";
import {
  AgeGroupSchema,
  NICKNAME_MAX_CODE_POINTS,
  RegionSchema,
  SubdivisionSchema,
} from "../../../shared/schemas/profile";
import { BROWSER_STORAGE } from "../../lib/browserStorage";

/**
 * The top page's profile form, kept while the visitor looks at POP Passport (PASS-04, decided in #143):
 * following the Passport link is a full page load, which would otherwise empty the form. Saved only when
 * that link is followed, in `sessionStorage` (this tab, gone when it closes), and removed once the top page has
 * read it back. Nothing is sent anywhere; the values are the same ones the form would send.
 */
export const LANDING_DRAFT_KEY = BROWSER_STORAGE.landingDraft.key;

const DraftSchema = z.strictObject({
  // What was typed, not yet validated (the form checks it on start), bounded like the input field.
  nickname: z.string().max(NICKNAME_MAX_CODE_POINTS * 2),
  ageGroup: z.union([AgeGroupSchema, z.literal("")]),
  region: z.union([RegionSchema, z.literal("")]),
  subdivision: z.union([SubdivisionSchema, z.literal("")]),
});

export type LandingDraft = z.infer<typeof DraftSchema>;

function storage(): Storage | undefined {
  try {
    return globalThis.sessionStorage ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveLandingDraft(draft: LandingDraft): void {
  const empty = Object.values(draft).every((value) => value === "");
  try {
    if (empty) storage()?.removeItem(LANDING_DRAFT_KEY);
    else storage()?.setItem(LANDING_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Not kept: the form simply starts empty again.
  }
}

/** Forget the saved form (the top page calls it once it has read it back). */
export function clearLandingDraft(): void {
  try {
    storage()?.removeItem(LANDING_DRAFT_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** The saved form; `null` when there is none or it is invalid. Pure, so safe in a state initializer. */
export function readLandingDraft(): LandingDraft | null {
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(LANDING_DRAFT_KEY) ?? null;
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const parsed = DraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
