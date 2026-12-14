import { Hono } from "hono";
import { type CountryCode, isCountryCode } from "../../shared/geo";
import { WEBSOCKET_QUERY } from "../../shared/protocol";
import type { HttpErrorBody } from "../../shared/types";
import { buildConnectRequest } from "../durable-objects/connection";
import type { AppBindings } from "../env";
import { errorCategory } from "../error-category";
import { isPassportRunning } from "../passport/switch";
import { isEmergencyStopOn } from "../security/emergency-stop";
import { isAllowedOrigin } from "../security/origin";
import { readSession, type Session, SessionSecretError } from "../session";
import { rejectUpgrade } from "../transport/frames";

/** Name of the single Coordinator DO instance (plan §4.1). */
export const COORDINATOR_NAME = "global";

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

/**
 * The query must be exactly `WEBSOCKET_QUERY` (`?v=<PROTOCOL_VERSION>`): no other parameters, no repeats, no alternative
 * encodings. The client never sends anything else, and nothing else has a meaning in this version.
 */
function hasSupportedVersion(url: URL): boolean {
  return url.search === WEBSOCKET_QUERY;
}

/**
 * chatpop negotiates no WebSocket subprotocol and its client never offers one. A browser that offered
 * one would fail the handshake anyway, because the reply never selects it (RFC 6455 §4.1).
 */
function offersSubprotocol(request: Request): boolean {
  return request.headers.has("Sec-WebSocket-Protocol");
}

/**
 * The connection country for POP Passport (PASS-02): `request.cf.country` when it is one of the dataset's
 * ISO 3166-1 codes, else `null` (missing, unknown `XX`, Tor `T1` and other special values). Read only while
 * Passport runs; nothing else of `request.cf` (city, coordinates, ASN, time zone) and no IP is ever read.
 */
function connectionCountry(request: Request, env: AppBindings): CountryCode | null {
  if (!isPassportRunning(env)) return null;
  const country = (request.cf as { country?: unknown } | undefined)?.country;
  return isCountryCode(country) ? country : null;
}

/**
 * `GET /api/ws?v=5` — the WebSocket upgrade (docs/protocol.md §2).
 *
 * Checked in order: Origin (403, nothing accepted), Upgrade header (426), no subprotocol offered (400),
 * emergency stop (`service_unavailable`, 4503, protocol §9), version, session. Every rejection after the
 * first three is delivered inside a Worker-side socket (fatal `error` frame + close code), without
 * contacting the DO. Accepted upgrades are forwarded to the Coordinator DO carrying only the internal
 * `sessionId` and its expiry, plus the connection country while Passport runs (`connectionCountry`); the
 * DO, which holds the per-session limit state, enforces the
 * connection-attempt limit (`LIMITS.connectRate`) and capacity (`server_busy`, 4429). No per-IP limit
 * exists, so no IP is ever read here.
 */
export const websocketRoutes = new Hono<{ Bindings: AppBindings }>();

websocketRoutes.get("/", async (c) => {
  const request = c.req.raw;
  // Cross-Site WebSocket Hijacking: only the app's own origin may open a socket.
  if (!isAllowedOrigin(request)) {
    return c.json({ error: "forbidden_origin" } satisfies HttpErrorBody, 403);
  }
  if (!isWebSocketUpgrade(request)) {
    return c.json({ error: "upgrade_required" } satisfies HttpErrorBody, 426, {
      Upgrade: "websocket",
    });
  }
  if (offersSubprotocol(request)) {
    return c.json({ error: "invalid_request" } satisfies HttpErrorBody, 400);
  }

  if (isEmergencyStopOn(c.env)) return rejectUpgrade("service_unavailable");
  if (!hasSupportedVersion(new URL(request.url))) return rejectUpgrade("unsupported_version");

  let session: Session | null;
  try {
    session = await readSession(request, c.env);
  } catch (err) {
    if (!(err instanceof SessionSecretError)) throw err;
    // Misconfiguration is a server fault, not the client's: bare close 4500 (protocol §6).
    console.error(
      JSON.stringify({ event: "ws_upgrade_failed", category: "session_secret_misconfigured" }),
    );
    return rejectUpgrade(null);
  }
  if (!session) return rejectUpgrade("session_invalid");

  try {
    const coordinator = c.env.MATCHING_COORDINATOR.getByName(COORDINATOR_NAME);
    return await coordinator.fetch(buildConnectRequest(session, connectionCountry(request, c.env)));
  } catch (err) {
    // DO unreachable (restart, deploy, overload): the client sees a server fault, close 4500.
    console.error(JSON.stringify({ event: "ws_upgrade_failed", category: errorCategory(err) }));
    return rejectUpgrade(null);
  }
});
