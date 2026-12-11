import { Hono } from "hono";
import type { AppBindings } from "./env";
import { sessionRoutes } from "./routes/session";
import { TurnstileSecretError } from "./security/turnstile";
import { SessionSecretError } from "./session";

/**
 * HTTP API for chatpop. Everything under `/api/*` is handled here;
 * the SPA itself is served by Workers Static Assets.
 */
export const app = new Hono<{ Bindings: AppBindings }>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

app.route("/session", sessionRoutes);

app.notFound((c) => c.json({ error: "not_found" }, 404));

/**
 * Category of an unhandled error that is safe to log: a fixed label, or the error's class name. Never the
 * message, stack, request, headers (they carry the session cookie), tokens or IPs.
 */
export function errorCategory(err: unknown): string {
  if (err instanceof SessionSecretError) return "session_secret_misconfigured";
  if (err instanceof TurnstileSecretError) return "turnstile_secret_misconfigured";
  if (err instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(err.name)) return err.name;
  return "unknown";
}

// Never expose internal error details to clients (plan §8.3 / §7). Operators get only the category.
app.onError((err, c) => {
  console.error(JSON.stringify({ event: "unhandled_error", category: errorCategory(err) }));
  return c.json({ error: "internal_error" }, 500);
});
