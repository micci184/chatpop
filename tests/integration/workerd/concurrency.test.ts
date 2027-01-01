import { runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";
import {
  closeClients,
  connect,
  freshCoordinator,
  joinAll,
  type Stub,
  type TestClient,
} from "./harness";

// Many clients at once on one Coordinator (I-23): simultaneous joins are paired exactly once, several
// pairs relay in parallel without crossing, and a client flooding malformed or forged frames in between
// changes nothing for the pairs. Absence checks follow a known round trip (a ping answered by the DO).

afterEach(closeClients);

/** Many sockets at once: a longer deadline than the default for every frame. */
const connectMany = (stub: Stub) => connect(stub, undefined, { timeoutMs: 5_000 });

describe("many clients on one Coordinator", () => {
  it("pairs simultaneous joins exactly once: disjoint pairs, nobody twice or alone", async () => {
    const stub = freshCoordinator();
    const all = await Promise.all(Array.from({ length: 12 }, () => connectMany(stub)));
    const matchIds = await joinAll(all);

    const members = new Map<string, TestClient[]>();
    matchIds.forEach((matchId, i) => {
      members.set(matchId, [...(members.get(matchId) ?? []), all[i] as TestClient]);
    });
    expect(members.size).toBe(6);
    for (const pair of members.values()) {
      expect(pair).toHaveLength(2);
      expect(pair[0]?.session.sessionId).not.toBe(pair[1]?.session.sessionId);
    }
    // Nobody got a second match or anything else.
    for (const client of all) expect(await client.untilPong()).toEqual([]);
  });

  it("relays every pair in parallel without crossing, even with a flooding client in between", async () => {
    const stub = freshCoordinator();
    const all = await Promise.all(Array.from({ length: 8 }, () => connectMany(stub)));
    const matchIds = await joinAll(all);
    const mallory = await connectMany(stub);

    const marker = (i: number, n: number) => `concurrency-marker-client${i}-msg${n}`;
    const forged = "concurrency-forged-text-never-delivered";
    for (let n = 0; n < 3; n++) {
      all.forEach((client, i) => {
        client.send(
          JSON.stringify({
            v: PROTOCOL_VERSION,
            type: "chat.send",
            matchId: matchIds[i],
            clientMsgId: `cid-client${i}-msg${n}`,
            text: marker(i, n),
          }),
        );
      });
      // Interleaved junk and forgeries against every live match id, from a session in none of them.
      mallory.send(new Uint8Array([0xff]).buffer);
      mallory.send("{not json");
      for (const matchId of new Set(matchIds)) {
        mallory.send(
          JSON.stringify({
            v: PROTOCOL_VERSION,
            type: "chat.send",
            matchId,
            clientMsgId: "forged",
            text: forged,
          }),
        );
      }
    }

    // Each client got exactly its partner's messages, in order, and acks for its own.
    for (const [i, client] of all.entries()) {
      const partner = matchIds.findIndex((id, j) => j !== i && id === matchIds[i]);
      const events = await client.untilPong();
      const messages = events.filter((event) => event.type === "chat.message");
      expect(messages.map((event) => (event as { text: string }).text)).toEqual([
        marker(partner, 0),
        marker(partner, 1),
        marker(partner, 2),
      ]);
      expect(events.filter((event) => event.type === "chat.ack")).toHaveLength(3);
      expect(
        events.filter((event) => event.type !== "chat.message" && event.type !== "chat.ack"),
      ).toEqual([]);
      expect(JSON.stringify(events)).not.toContain(forged);
    }

    // Mallory only ever got errors (some dropped by the error-reply cap), never a message or match. The
    // pong is not an error reply, so it is answered despite the cap: everything before it has arrived.
    const answers = await mallory.untilPong();
    expect(answers.length).toBeGreaterThan(0);
    expect(answers.every((event) => event.type === "error")).toBe(true);
    expect(JSON.stringify(answers)).not.toContain("concurrency-marker");

    // Nothing was stored for any of it.
    const tables = await runInDurableObject(stub, async (_instance, state) =>
      state.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .map((row) => row.name)
        .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_")),
    );
    expect(tables).toEqual(["session_limits"]);
  });
});
