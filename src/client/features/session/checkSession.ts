import { API_PATHS } from "../../../shared/protocol";
import { SessionInfoResponseSchema } from "../../../shared/schemas";

/**
 * Outcome of the connection preflight `GET /api/session` (docs/protocol.md §1 step 1, §2):
 * - `valid`: the session cookie is still good; connect without Turnstile.
 * - `invalid`: `401 session_invalid`; the user must verify again (landing page).
 * - `unavailable`: `503 service_unavailable` (emergency stop); show maintenance, do not retry.
 * - `failed`: network error or any other answer; treat like a lost connection.
 */
export type SessionCheck = "valid" | "invalid" | "unavailable" | "failed";

export async function checkSession(fetchFn: typeof fetch = fetch): Promise<SessionCheck> {
  let res: Response;
  try {
    res = await fetchFn(API_PATHS.session, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    return "failed";
  }
  if (res.status === 401) return "invalid";
  if (res.status === 503) return "unavailable";
  if (res.status !== 200) return "failed";
  try {
    return SessionInfoResponseSchema.safeParse(await res.json()).success ? "valid" : "failed";
  } catch {
    return "failed";
  }
}
