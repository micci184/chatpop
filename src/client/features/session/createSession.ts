import { HttpErrorBodySchema, SessionInfoResponseSchema } from "../../../shared/schemas";

/**
 * Outcome of `POST /api/session` (docs/protocol.md §2), reduced to what the start flow acts on.
 * - `turnstile_failed`: the token was rejected or reused; run the widget again.
 * - `rate_limited` / `service_unavailable`: wait, then let the user retry (I-20).
 * - `failed`: anything else (network, 4xx/5xx, unexpected body); let the user retry.
 */
export type CreateSessionResult =
  | { ok: true; sessionExpiresAt: number }
  | { ok: false; error: "turnstile_failed" | "rate_limited" | "service_unavailable" | "failed" };

/**
 * Exchanges a one-time Turnstile token for the HttpOnly session cookie. The token is sent once and not
 * kept. The WebSocket connection and its state machine are I-18's; this only creates the session.
 */
export async function createSession(
  turnstileToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<CreateSessionResult> {
  let res: Response;
  try {
    res = await fetchFn("/api/session", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ turnstileToken }),
    });
  } catch {
    return { ok: false, error: "failed" };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, error: "failed" };
  }

  if (res.status === 201) {
    const info = SessionInfoResponseSchema.safeParse(body);
    return info.success
      ? { ok: true, sessionExpiresAt: info.data.sessionExpiresAt }
      : { ok: false, error: "failed" };
  }
  const error = HttpErrorBodySchema.safeParse(body);
  if (!error.success) return { ok: false, error: "failed" };
  switch (error.data.error) {
    case "turnstile_failed":
    case "rate_limited":
    case "service_unavailable":
      return { ok: false, error: error.data.error };
    default:
      return { ok: false, error: "failed" };
  }
}
