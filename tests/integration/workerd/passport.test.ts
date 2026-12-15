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
import { createSessionToken, SESSION_COOKIE_NAME, type Session } from "../../../src/server/session";
import type { CountryCode } from "../../../src/shared/geo";
import { CloseCode, decodeServerEvent, websocketUrl } from "../../../src/shared/protocol";
import type { ServerEvent } from "../../../src/shared/types";

// POP Passport stamps (PASS-02) over real sockets, on a fresh Coordinator instance per test: the award
// matrix, once per match, consent per join, the stop switch, the missing key, hibernation and the Worker's
// connection country. The country is injected the way the Worker does it (the internal connect request),
// never through anything a client can send.

const TEST_SECRET = "integration-test-session-secret-0123456789";
const STAMP_KEY = "integration-test-passport-stamp-key-0123456789";
const MATCH_FREE = { v: 11, type: "queue.join" } as const;

type Stub = DurableObjectStub<MatchingCoordinator>;
type Flags = { collect?: boolean; shareCountry?: boolean };

class TestClient {
  readonly frames: string[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private waiters: (() => void)[] = [];

  constructor(
    readonly ws: WebSocket,
    readonly session: Session,
  ) {
    this.closed = new Promise((resolve) => {
      ws.addEventListener("close", (event) => {
        resolve({ code: event.code, reason: event.reason });
        this.wake();
      });
    });
    ws.addEventListener("message", (event) => {
      this.frames.push(event.data as string);
      this.wake();
    });
    ws.accept();
  }

  private wake(): void {
    for (const waiter of this.waiters.splice(0)) waiter();
  }

  async next(): Promise<ServerEvent> {
    const deadline = Date.now() + 2_000;
    while (this.frames.length === 0) {
      if (Date.now() > deadline) throw new Error("no frame received");
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
    const decoded = decodeServerEvent(this.frames.shift() as string);
    if (!decoded.ok) throw new Error(`invalid server frame: ${decoded.code}`);
    return decoded.event;
  }

  /** Every frame received so far, decoded, and the queue emptied. */
  drain(): ServerEvent[] {
    return this.frames.splice(0).map((raw) => {
      const decoded = decodeServerEvent(raw);
      if (!decoded.ok) throw new Error(`invalid server frame: ${decoded.code}`);
      return decoded.event;
    });
  }

  send(value: unknown): void {
    this.ws.send(JSON.stringify(value));
  }

  join(flags?: Flags): void {
    this.send(flags ? { ...MATCH_FREE, passport: flags } : MATCH_FREE);
  }

  chat(matchId: string, clientMsgId: string): void {
    this.send({ v: 11, type: "chat.send", matchId, clientMsgId, text: "hello" });
  }

  async close(): Promise<void> {
    try {
      this.ws.close(CloseCode.normal, "done");
    } catch {
      // already closed
    }
    await this.closed;
  }
}

const clients: TestClient[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  vi.restoreAllMocks();
  resetPassportStopLogForTests();
});

let instances = 0;
async function freshCoordinator(
  setup: (instance: MatchingCoordinator) => void = () => {},
): Promise<Stub> {
  const stub = env.MATCHING_COORDINATOR.getByName(`passport-test-${Date.now()}-${++instances}`);
  await runInDurableObject(stub, (instance: MatchingCoordinator) => {
    instance.stampSecret = STAMP_KEY;
    instance.passportRunning = true;
    setup(instance);
  });
  return stub;
}

async function connect(stub: Stub, country: CountryCode | null = null): Promise<TestClient> {
  const { session } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
  const res = await stub.fetch(buildConnectRequest(session, country));
  expect(res.status).toBe(101);
  if (!res.webSocket) throw new Error("no WebSocket on the response");
  const client = new TestClient(res.webSocket, session);
  clients.push(client);
  expect((await client.next()).type).toBe("session.ready");
  return client;
}

/** Join `a` then `b` with their flags; returns the match id. */
async function pair(a: TestClient, b: TestClient, fa?: Flags, fb?: Flags): Promise<string> {
  a.join(fa);
  expect((await a.next()).type).toBe("queue.waiting");
  b.join(fb);
  expect((await b.next()).type).toBe("queue.waiting");
  const found = await b.next();
  expect(found.type).toBe("match.found");
  expect((await a.next()).type).toBe("match.found");
  return (found as { matchId: string }).matchId;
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

const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

function stamps(client: TestClient): string[] {
  return client
    .drain()
    .filter((event) => event.type === "passport.stamp")
    .map((event) => (event as { stamp: string }).stamp);
}

describe("stamp award", () => {
  it("gives the collecting side the sharing partner's country after both have sent", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const matchId = await pair(a, b, { collect: true }, { shareCountry: true });

    a.chat(matchId, "a-1");
    expect((await a.next()).type).toBe("chat.ack");
    expect((await b.next()).type).toBe("chat.message");
    await settle();
    expect(stamps(a)).toEqual([]); // only one side has sent

    b.chat(matchId, "b-1");
    expect((await b.next()).type).toBe("chat.ack");
    expect((await a.next()).type).toBe("chat.message");
    const event = await a.next();
    expect(event).toEqual({ v: 11, type: "passport.stamp", matchId, stamp: expect.any(String) });
    const stamp = (event as { stamp: string }).stamp;
    expect(await verifyStamp([STAMP_KEY], stamp)).toEqual({
      country: "JP",
      issuedAt: expect.any(Number),
    });
    // Nothing for the side that does not collect; nothing names a session, match or partner.
    await settle();
    expect(stamps(b)).toEqual([]);
    expect(stamp).not.toContain(b.session.sessionId);
    expect(stamp).not.toContain(matchId);
  });

  it("issues at most one stamp per match and side", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const both = { collect: true, shareCountry: true };
    const matchId = await pair(a, b, both, both);
    await exchange(a, b, matchId, "1");
    await settle();
    const first = [...stamps(a), ...stamps(b)];
    expect(first.map((s) => s.split(".")[1]).sort()).toEqual(["FR", "JP"]);
    for (const tag of ["2", "3"]) {
      a.chat(matchId, `a-${tag}`);
      b.chat(matchId, `b-${tag}`);
    }
    await settle();
    expect(stamps(a)).toEqual([]);
    expect(stamps(b)).toEqual([]);
  });

  it.each([
    ["the partner does not share", { collect: true }, {}, "JP"],
    ["the partner has no valid country", { collect: true }, { shareCountry: true }, null],
    ["nobody collects", { shareCountry: true }, { shareCountry: true }, "JP"],
    ["no flags at all", undefined, undefined, "JP"],
  ] as const)("issues nothing when %s", async (_, fa, fb, country) => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, country);
    const matchId = await pair(a, b, fa, fb);
    await exchange(a, b, matchId);
    await settle();
    expect(stamps(a)).toEqual([]);
    expect(stamps(b)).toEqual([]);
  });

  it("writes no Passport state for chats where no stamp is possible", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const matchId = await pair(a, b);
    await exchange(a, b, matchId);
    await runInDurableObject(stub, (_instance, state) => {
      for (const ws of state.getWebSockets()) {
        expect(readAttachment(ws)?.passport).toMatchObject({ sentIn: null, decidedIn: null });
      }
    });
  });

  it("applies consent per join: withdrawing it before the next join stops the next stamp", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const first = await pair(a, b, { collect: true }, { shareCountry: true });
    await exchange(a, b, first);
    expect((await a.next()).type).toBe("passport.stamp");

    a.send({ v: 11, type: "chat.leave", matchId: first });
    await settle();
    a.drain();
    b.drain();
    // Joined again without sharing: the next chat between them earns nothing.
    await runInDurableObject(stub, (instance: MatchingCoordinator) => {
      instance.rateLimits = { ...instance.rateLimits, requeueCooldownMs: 0 };
    });
    const second = await pair(a, b, { collect: true }, {});
    await exchange(a, b, second);
    await settle();
    expect(stamps(a)).toEqual([]);
  });

  it("sends no stamp once the chat has ended", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const matchId = await pair(a, b, { collect: true }, { shareCountry: true });
    a.send({ v: 11, type: "chat.leave", matchId });
    await settle();
    a.drain();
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
    await settle();
    expect(stamps(a)).toEqual([]);
  });

  it("keeps the decision across hibernation: no stamp is lost or issued twice", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const matchId = await pair(a, b, { collect: true }, { shareCountry: true });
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
    await settle();
    expect(stamps(a)).toEqual([]);
  });
});

describe("cost and storage on the chat path (PASS-05)", () => {
  it("awards a stamp with no storage or alarm write, and leaves no Passport trace in storage", async () => {
    const stub = await freshCoordinator();
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const both = { collect: true, shareCountry: true };
    const matchId = await pair(a, b, both, both);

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
    await settle();
    const [stampA] = stamps(a);
    const [stampB] = stamps(b);
    expect([stampA, stampB]).toEqual([expect.any(String), expect.any(String)]);
    // The award rides on the relay of the second side's first message: no storage, no alarm (plan §4, §12).
    expect(writes).toEqual({ storage: 0, alarm: 0 });

    a.send({ v: 11, type: "chat.leave", matchId });
    await settle();
    await a.close();
    await b.close();
    await settle();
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
    const stub = await freshCoordinator((instance) => {
      instance.passportRunning = false;
    });
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const matchId = await pair(a, b, { collect: true }, { shareCountry: true });
    await exchange(a, b, matchId);
    await settle();
    expect(stamps(a)).toEqual([]);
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
    const stub = await freshCoordinator((instance) => {
      instance.stampSecret = undefined;
    });
    const a = await connect(stub, "FR");
    const b = await connect(stub, "JP");
    const both = { collect: true, shareCountry: true };
    const matchId = await pair(a, b, both, both);
    await exchange(a, b, matchId);
    await exchange(a, b, matchId, "2");
    await settle();
    expect(stamps(a)).toEqual([]);
    expect(stamps(b)).toEqual([]);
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
    const stub = await freshCoordinator();
    const { session } = await createSessionToken(TEST_SECRET, Date.now(), LIMITS.sessionTtlMs);
    const request = buildConnectRequest(session);
    const headers = new Headers(request.headers);
    headers.set(CONNECTION_COUNTRY_HEADER, "XX");
    const res = await stub.fetch(new Request(request.url, { headers }));
    expect(res.status).toBe(404);
  });
});
