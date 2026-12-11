import { DurableObject } from "cloudflare:workers";

/**
 * Matching Coordinator Durable Object (SQLite-backed, plan §4 / §4.1).
 *
 * The MVP uses a single instance to own the waiting queue, active pairs and
 * WebSocket connections. This class is only the skeleton wired up in I-02;
 * matching (I-08) and the WebSocket lifecycle are implemented by later issues.
 *
 * Never store or log chat message bodies, tokens, cookies, secrets or raw IPs
 * in this object's storage, WebSocket attachments or logs.
 */
export class MatchingCoordinator extends DurableObject<Env> {
  override async fetch(_request: Request): Promise<Response> {
    return Response.json({ error: "not_implemented" }, { status: 501 });
  }
}
