import { API_PATHS } from "../../../shared/protocol";
import { OnlineResponseSchema } from "../../../shared/schemas";

/** A count older than this is not shown (docs/feature-expansion-plan.md §6.3). */
export const ONLINE_MAX_AGE_MS = 2 * 60_000;

/** A request that takes longer is abandoned and the line hidden. */
export const ONLINE_TIMEOUT_MS = 10_000;

/**
 * `GET /api/online` (PRESENCE-01, docs/protocol.md §2): the number of anonymous sessions connected now,
 * or `null` when it cannot be shown: network error, timeout, any status but 200, a body that does not
 * match `OnlineResponseSchema`, or a count older than `ONLINE_MAX_AGE_MS`. Never throws and never
 * makes up a value: only a validated number leaves this function.
 */
export async function fetchOnline(
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ONLINE_TIMEOUT_MS);
  try {
    // The response is public and cacheable for 30 s; the browser may reuse it, which is intended.
    const res = await fetchFn(API_PATHS.online, {
      method: "GET",
      credentials: "omit",
      signal: controller.signal,
    });
    if (res.status !== 200) return null;
    const parsed = OnlineResponseSchema.safeParse(await res.json());
    if (!parsed.success) return null;
    if (now() - parsed.data.at > ONLINE_MAX_AGE_MS) return null;
    return parsed.data.online;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
