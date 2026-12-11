import { Hono } from "hono";

/**
 * HTTP API for chatpop. Everything under `/api/*` is handled here;
 * the SPA itself is served by Workers Static Assets.
 */
export const app = new Hono<{ Bindings: Env }>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

app.notFound((c) => c.json({ error: "not_found" }, 404));

// Never expose internal error details to clients (plan §8.3 / §7).
app.onError((_err, c) => c.json({ error: "internal_error" }, 500));
