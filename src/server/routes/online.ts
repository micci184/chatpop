import { Hono } from "hono";
import type { HttpErrorBody, OnlineResponse } from "../../shared/types";
import type { AppBindings } from "../env";
import { isEmergencyStopOn } from "../security/emergency-stop";
import { COORDINATOR_NAME } from "./websocket";

/** Seconds a counted total is served from the edge cache and by browsers (plan §6.2). */
export const ONLINE_CACHE_SECONDS = 30;

/** `Cache-Control` of a counted total: shared by every visitor, nothing personal in it. */
export const ONLINE_CACHE_CONTROL = `public, max-age=${ONLINE_CACHE_SECONDS}`;

function errorBody(error: HttpErrorBody["error"]): HttpErrorBody {
  return { error };
}

/**
 * `GET /api/online` (PRESENCE-01, docs/protocol.md "HTTP API"): `{ online, at }`, the number of anonymous
 * sessions with an open connection. Checked in order:
 *
 * 1. Emergency stop → `503 service_unavailable` (no-store), before the cache: a stopped service shows
 *    no count.
 * 2. A cross-origin `Origin` → `403 forbidden_origin`. Browsers send no `Origin` on a same-origin `GET`,
 *    so a missing one is fine; the response carries no CORS headers either, so other sites cannot read it.
 * 3. Any query string or body → `400 invalid_request`: there are no parameters, and none can bypass the
 *    cache key.
 * 4. The edge cache (Cache API) under one fixed key; only on a miss is the Coordinator asked, and the
 *    answer is cached for `ONLINE_CACHE_SECONDS`. So the Coordinator is woken at most once per cache
 *    window per location, however many visitors ask.
 *
 * No cookie or session is read: the count is public and the same for everyone.
 */
export const onlineRoutes = new Hono<{ Bindings: AppBindings }>();

onlineRoutes.get("/", async (c) => {
  const request = c.req.raw;
  if (isEmergencyStopOn(c.env)) return c.json(errorBody("service_unavailable"), 503);

  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== url.origin) return c.json(errorBody("forbidden_origin"), 403);
  const declaredBody = request.headers.get("Content-Length");
  if (
    url.search !== "" ||
    (declaredBody !== null && declaredBody !== "0") ||
    request.body !== null
  ) {
    return c.json(errorBody("invalid_request"), 400);
  }

  const cache = caches.default;
  const key = new Request(`${url.origin}/api/online`, { method: "GET" });
  const cached = await cache.match(key);
  if (cached) return cached;

  const coordinator = c.env.MATCHING_COORDINATOR.getByName(COORDINATOR_NAME);
  const counted = await coordinator.online();
  const body: OnlineResponse = { online: counted.online, at: counted.at };
  const response = Response.json(body, { headers: { "Cache-Control": ONLINE_CACHE_CONTROL } });
  c.executionCtx.waitUntil(cache.put(key, response.clone()));
  return response;
});
