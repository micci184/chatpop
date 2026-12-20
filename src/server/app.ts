import { Hono } from "hono";
import type { AppBindings } from "./env";
import { errorCategory } from "./error-category";
import { onlineRoutes } from "./routes/online";
import { passportRoutes } from "./routes/passport";
import { sessionRoutes } from "./routes/session";
import { translateRoutes } from "./routes/translate";
import { websocketRoutes } from "./routes/websocket";

export { errorCategory } from "./error-category";

/**
 * HTTP API for chatpop. Everything under `/api/*` is handled here;
 * the SPA itself is served by Workers Static Assets.
 */
export const app = new Hono<{ Bindings: AppBindings }>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

app.route("/session", sessionRoutes);

app.route("/online", onlineRoutes);

app.route("/ws", websocketRoutes);

app.route("/passport", passportRoutes);

app.route("/translate", translateRoutes);

app.notFound((c) => c.json({ error: "not_found" }, 404));

// Never expose internal error details to clients (plan §8.3 / §7). Operators get only the category.
app.onError((err, c) => {
  console.error(JSON.stringify({ event: "unhandled_error", category: errorCategory(err) }));
  return c.json({ error: "internal_error" }, 500);
});
