import { Hono } from "hono";
import type { AppBindings } from "./env";
import { sessionRoutes } from "./routes/session";

/**
 * HTTP API for chatpop. Everything under `/api/*` is handled here;
 * the SPA itself is served by Workers Static Assets.
 */
export const app = new Hono<{ Bindings: AppBindings }>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

app.route("/session", sessionRoutes);

app.notFound((c) => c.json({ error: "not_found" }, 404));

// Never expose internal error details to clients (plan §8.3 / §7), and never log request data:
// headers carry the session cookie.
app.onError((_err, c) => c.json({ error: "internal_error" }, 500));
