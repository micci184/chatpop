import {
  createExecutionContext,
  env,
  runInDurableObject,
  waitOnExecutionContext,
} from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../../src/config/limits";
import {
  buildConnectRequest,
  CONNECTION_COUNTRY_HEADER,
  readAttachment,
} from "../../../src/server/durable-objects/connection";
import type { MatchingCoordinator } from "../../../src/server/durable-objects/matching-coordinator";
import type { AppBindings } from "../../../src/server/env";
import worker from "../../../src/server/index";
import { verifyStamp } from "../../../src/server/passport/stamp";
import { resetPassportStopLogForTests } from "../../../src/server/passport/switch";
import { createSessionToken, SESSION_COOKIE_NAME } from "../../../src/server/session";
import type { CountryCode } from "../../../src/shared/geo";
import { PROTOCOL_VERSION, websocketUrl } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";
import {
  closeClients,
  connect,
  freshCoordinator,
  newSession,
  pair,
  type Stub,
  TEST_SECRET,
  type TestClient,
} from "./harness";

// POP Passport stamps (PASS-02) over real sockets, on a fresh Coordinator instance per test: the award
// matrix, once per match, consent per join, the stop switch, the missing key, hibernation and the Worker's
// connection country. The country is injected the way the Worker does it (the internal connect request),
// never through anything a client can send.

const STAMP_KEY = "integration-test-passport-stamp-key-0123456789";
const MATCH_FREE = { v: PROTOCOL_VERSION, type: "queue.join" } as const;

type Flags = { collect?: boolean; shareCountry?: boolean };

afterEach(async () => {
  await closeClients();
  vi.restoreAllMocks();
  resetPassportStopLogForTests();
});

/** A fresh instance with a stamp key and Passport running, then `setup`. */
function passportCoordinator(
  setup: (instance: MatchingCoordinator) => void = () => {},
): Promise<Stub> {
  return freshCoordinator((instance) => {
    instance.stampSecret = STAMP_KEY;
    instance.passportRunning = true;
    setup(instance);
  });
}

/** Connect with the connection country the Worker would pass on. */
function connectFrom(stub: Stub, country: CountryCode | null): Promise<TestClient> {
  return connect(stub, undefined, { country });
}

function joinFrame(flags?: Flags): string {
  return JSON.stringify(flags ? { ...MATCH_FREE, passport: flags } : MATCH_FREE);
}

/** Join `a` then `b` with their flags; returns the match id. */
function pairWith(a: TestClient, b: TestClient, fa?: Flags, fb?: Flags): Promise<string> {
  return pair(a, b, { joins: [joinFrame(fa), joinFrame(fb)], partner: expect.anything() });
}

/** Both sides send one message; each receives the other's message and its own ack. */
async function exchange(a: TestClient, b: TestClient, matchId: string, tag = "1"): Promise<void> {
  a.chat(matchId, `a-${tag}`);
  expect((await a.next()).type).toBe("chat.ack");
  expect((await b.next()).type).toBe("chat.message");
  b.chat(matchId, `b-${tag}`);
  expect((await b.next()).type).toBe("chat.ack");
  expect((await a.next()).type).toBe("chat.message");
}

/**
 * The stamps `client` receives before the answer to a round trip (`untilPong()`). A stamp is signed and
 * sent while the frame that decided it is handled, so once every frame that could decide one has been
 * answered (its ack or relayed message seen), the round trip shows whether a stamp was sent.
 */
async function stamps(client: TestClient): Promise<string[]> {
  return (await client.untilPong())
    .filter((event) => event.type === "passport.stamp")
    .map((event) => (event as { stamp: string }).stamp);
}

describe("stamp award", () => {
  it("gives the collecting side the sharing partner's country after both have sent", async () => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const matchId = await pairWith(a, b, { collect: true }, { shareCountry: true });

    a.chat(matchId, "a-1");
    expect((await a.next()).type).toBe("chat.ack");
    expect((await b.next()).type).toBe("chat.message");
    expect(await stamps(a)).toEqual([]); // only one side has sent

    b.chat(matchId, "b-1");
    expect((await b.next()).type).toBe("chat.ack");
    expect((await a.next()).type).toBe("chat.message");
    const event = await a.next();
    expect(event).toEqual({
      v: PROTOCOL_VERSION,
      type: "passport.stamp",
      matchId,
      stamp: expect.any(String),
    });
    const stamp = (event as { stamp: string }).stamp;
    expect(await verifyStamp([STAMP_KEY], stamp)).toEqual({
      country: "JP",
      issuedAt: expect.any(Number),
    });
    // Nothing for the side that does not collect; nothing names a session, match or partner.
    expect(await stamps(b)).toEqual([]);
    expect(stamp).not.toContain(b.session.sessionId);
    expect(stamp).not.toContain(matchId);
  });

  it("issues at most one stamp per match and side", async () => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const both = { collect: true, shareCountry: true };
    const matchId = await pairWith(a, b, both, both);
    await exchange(a, b, matchId, "1");
    const first = [...(await stamps(a)), ...(await stamps(b))];
    expect(first.map((s) => s.split(".")[1]).sort()).toEqual(["FR", "JP"]);
    // Every later frame answered before the round trip (a stray stamp would also fail the exchange).
    await exchange(a, b, matchId, "2");
    await exchange(a, b, matchId, "3");
    expect(await stamps(a)).toEqual([]);
    expect(await stamps(b)).toEqual([]);
  });

  it.each([
    ["the partner does not share", { collect: true }, {}, "JP"],
    ["the partner has no valid country", { collect: true }, { shareCountry: true }, null],
    ["nobody collects", { shareCountry: true }, { shareCountry: true }, "JP"],
    ["no flags at all", undefined, undefined, "JP"],
  ] as const)("issues nothing when %s", async (_, fa, fb, country) => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, country);
    const matchId = await pairWith(a, b, fa, fb);
    await exchange(a, b, matchId);
    expect(await stamps(a)).toEqual([]);
    expect(await stamps(b)).toEqual([]);
  });

  it("writes no Passport state for chats where no stamp is possible", async () => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const matchId = await pairWith(a, b);
    await exchange(a, b, matchId);
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets()) {
        expect(readAttachment(ws)?.passport).toMatchObject({ sentIn: null, decidedIn: null });
      }
    });
  });

  it("applies consent per join: withdrawing it before the next join stops the next stamp", async () => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const first = await pairWith(a, b, { collect: true }, { shareCountry: true });
    await exchange(a, b, first);
    expect((await a.next()).type).toBe("passport.stamp");

    a.leave(first);
    await a.take("chat.ended");
    await b.take("chat.ended");
    // Joined again without sharing: the next chat between them earns nothing.
    await runInDurableObject(stub, (instance: MatchingCoordinator) => {
      instance.rateLimits = { ...instance.rateLimits, requeueCooldownMs: 0 };
    });
    const second = await pairWith(a, b, { collect: true }, {});
    await exchange(a, b, second);
    expect(await stamps(a)).toEqual([]);
  });

  it("sends no stamp once the chat has ended", async () => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const matchId = await pairWith(a, b, { collect: true }, { shareCountry: true });
    a.leave(matchId);
    await a.take("chat.ended");
    // A stamp decided for that match but signed after the end is dropped.
    await runInDurableObject(stub, async (instance: MatchingCoordinator, state) => {
      const [ws] = state.getWebSockets(a.session.sessionId);
      const internals = instance as unknown as {
        pendingStamps: { to: WebSocket; matchId: string; country: CountryCode; at: number }[];
        issueStamps(): Promise<void>;
      };
      internals.pendingStamps.push({ to: ws as WebSocket, matchId, country: "JP", at: Date.now() });
      await internals.issueStamps();
    });
    expect(await stamps(a)).toEqual([]);
  });

  it("keeps the decision across hibernation: no stamp is lost or issued twice", async () => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const matchId = await pairWith(a, b, { collect: true }, { shareCountry: true });
    a.chat(matchId, "a-1");
    expect((await a.next()).type).toBe("chat.ack");
    expect((await b.next()).type).toBe("chat.message");
    // Hibernation: memory is rebuilt from the attachments, which remember that `a` has sent.
    await runInDurableObject(stub, (instance: MatchingCoordinator) =>
      instance.restoreConnections(),
    );
    b.chat(matchId, "b-1");
    expect((await b.next()).type).toBe("chat.ack");
    expect((await a.next()).type).toBe("chat.message");
    expect((await a.next()).type).toBe("passport.stamp");
    await runInDurableObject(stub, (instance: MatchingCoordinator) =>
      instance.restoreConnections(),
    );
    await exchange(a, b, matchId, "2");
    expect(await stamps(a)).toEqual([]);
  });
});

describe("cost and storage on the chat path (PASS-05)", () => {
  it("awards a stamp with no storage or alarm write, and leaves no Passport trace in storage", async () => {
    const stub = await passportCoordinator();
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const both = { collect: true, shareCountry: true };
    const matchId = await pairWith(a, b, both, both);

    const writes = { storage: 0, alarm: 0 };
    await runInDurableObject(stub, (_instance: MatchingCoordinator, state) => {
      const exec = state.storage.sql.exec.bind(state.storage.sql);
      vi.spyOn(state.storage.sql, "exec").mockImplementation((query, ...bindings) => {
        if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(query)) writes.storage += 1;
        return exec(query, ...bindings);
      });
      for (const method of ["setAlarm", "deleteAlarm"] as const) {
        const original = state.storage[method].bind(state.storage) as (...args: never[]) => unknown;
        vi.spyOn(state.storage, method).mockImplementation(((...args: never[]) => {
          writes.alarm += 1;
          return original(...args);
        }) as never);
      }
    });
    a.chat(matchId, "a-1");
    b.chat(matchId, "b-1");
    a.chat(matchId, "a-2");
    b.chat(matchId, "b-2");
    // Both acks and both relayed messages on each side: every frame has been handled.
    const [stampA, stampB] = await Promise.all(
      [a, b].map(async (client) => {
        const seen: ServerEvent[] = [];
        const count = (type: string) => seen.filter((event) => event.type === type).length;
        while (count("chat.ack") < 2 || count("chat.message") < 2) seen.push(await client.next());
        return [...seen, ...(await client.untilPong())]
          .filter((event) => event.type === "passport.stamp")
          .map((event) => (event as { stamp: string }).stamp)[0];
      }),
    );
    expect([stampA, stampB]).toEqual([expect.any(String), expect.any(String)]);
    // The award rides on the relay of the second side's first message: no storage, no alarm (plan §4, §12).
    expect(writes).toEqual({ storage: 0, alarm: 0 });

    a.leave(matchId);
    await a.take("chat.ended");
    await b.take("chat.ended");
    await a.close();
    await b.close();
    // Both close handlers have saved the sessions' limit state (the requeue cooldown runs for both).
    await vi.waitFor(async () => {
      const saved = await runInDurableObject(stub, (_instance: MatchingCoordinator, state) =>
        state.storage.sql.exec("SELECT session_id FROM session_limits").toArray(),
      );
      expect(saved).toHaveLength(2);
    });
    // Whatever the Coordinator keeps after the chat (limit state) holds no country, stamp or match id.
    const stored = await runInDurableObject(stub, (_instance: MatchingCoordinator, state) => {
      const tables = state.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .map((row) => row.name)
        .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_"));
      return JSON.stringify(
        tables.map((name) => state.storage.sql.exec(`SELECT * FROM "${name}"`).toArray()),
      );
    });
    for (const secret of [stampA, stampB, matchId, '"FR"', '"JP"'] as string[]) {
      expect(stored).not.toContain(secret);
    }
  });
});

describe("switches and failures", () => {
  it("ignores the flags and issues nothing while Passport is stopped", async () => {
    const stub = await passportCoordinator((instance) => {
      instance.passportRunning = false;
    });
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const matchId = await pairWith(a, b, { collect: true }, { shareCountry: true });
    await exchange(a, b, matchId);
    expect(await stamps(a)).toEqual([]);
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets()) {
        expect(readAttachment(ws)?.passport).toEqual({
          country: null,
          collect: false,
          share: false,
          sentIn: null,
          decidedIn: null,
        });
      }
    });
  });

  it("issues nothing without a usable stamp key, logs the category once, and chat goes on", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stub = await passportCoordinator((instance) => {
      instance.stampSecret = undefined;
    });
    const a = await connectFrom(stub, "FR");
    const b = await connectFrom(stub, "JP");
    const both = { collect: true, shareCountry: true };
    const matchId = await pairWith(a, b, both, both);
    await exchange(a, b, matchId);
    await exchange(a, b, matchId, "2");
    expect(await stamps(a)).toEqual([]);
    expect(await stamps(b)).toEqual([]);
    expect(log.mock.calls).toEqual([
      [
        JSON.stringify({
          event: "passport_stamp_failed",
          category: "stamp_secret_misconfigured",
        }),
      ],
    ]);
  });
});

describe("connection country at the upgrade (Worker)", () => {
  const BASE = "https://chatpop.example";
  const ws = new URL(websocketUrl(new URL(BASE)));

  async function forwarded(
    cf: { country?: unknown } | undefined,
    overrides: Partial<AppBindings> = {},
  ): Promise<string | null> {
    const { token } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
    let seen: Request | null = null;
    const coordinator = {
      getByName() {
        return {
          fetch: async (request: Request) => {
            seen = request;
            return new Response(null, { status: 404 });
          },
        };
      },
    } as unknown as AppBindings["MATCHING_COORDINATOR"];
    const request = new Request(`${BASE}${ws.pathname}${ws.search}`, {
      headers: {
        Origin: BASE,
        Upgrade: "websocket",
        Cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
      ...(cf && { cf }),
    } as RequestInit);
    const ctx = createExecutionContext();
    await worker.fetch(
      request as Request<unknown, IncomingRequestCfProperties>,
      {
        ...env,
        SESSION_SECRET: TEST_SECRET,
        MATCHING_COORDINATOR: coordinator,
        ...overrides,
      },
      ctx,
    );
    await waitOnExecutionContext(ctx);
    if (seen === null) throw new Error("the Coordinator was not contacted");
    return (seen as Request).headers.get(CONNECTION_COUNTRY_HEADER);
  }

  it("forwards a dataset country", async () => {
    expect(await forwarded({ country: "JP" })).toBe("JP");
  });

  it.each([
    ["missing", undefined],
    ["unknown", { country: "XX" }],
    ["Tor", { country: "T1" }],
    ["lower case", { country: "jp" }],
    ["not a string", { country: 81 }],
  ])("forwards nothing for a %s country", async (_, cf) => {
    expect(await forwarded(cf)).toBeNull();
  });

  it("forwards nothing while Passport is stopped", async () => {
    expect(
      await forwarded({ country: "JP" }, {
        PASSPORT_STOP: "on",
      } as unknown as Partial<AppBindings>),
    ).toBeNull();
  });

  it("refuses a malformed country header on the internal connect request", async () => {
    const stub = await passportCoordinator();
    const request = buildConnectRequest(await newSession());
    const headers = new Headers(request.headers);
    headers.set(CONNECTION_COUNTRY_HEADER, "XX");
    const res = await stub.fetch(new Request(request.url, { headers }));
    expect(res.status).toBe(404);
  });
});
