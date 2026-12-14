import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteBackup,
  enableBackup,
  pullPassport,
  reissuePhrase,
  restoreBackup,
  setBackupFetchForTests,
  signOutDevice,
  syncPassport,
} from "../../../src/client/features/passport/backup";
import {
  addStamp,
  PASSPORT_STORAGE_KEY,
  parsePassport,
  readPassport,
  resetPassportForTests,
  setPassportNickname,
} from "../../../src/client/features/passport/store";

// The Passport backup on the device (PASS-03): requests, the retry queue in localStorage, signed-out
// devices and what is never stored.

const stamp = (country: string, at = 1_765_000_000_000) => `p1.${country}.${at}.${"A".repeat(43)}`;
const PHRASE = "0123456789ABCDEFGHJKMNPQRS";

type Handler = (method: string, path: string, body: unknown) => Response | Promise<Response>;
let calls: { method: string; path: string; body: unknown }[];

function serve(handler: Handler): void {
  setBackupFetchForTests(async (input, init) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    expect(init?.credentials).toBe("same-origin");
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    return handler(method, path, body);
  });
}

const state = (countries: string[], nickname: string | null = null) => ({
  nickname,
  stamps: countries.map((c) => stamp(c, 1_765_000_000_999)),
});
const error = (code: string, status: number) => Response.json({ error: code }, { status });

beforeEach(() => {
  localStorage.clear();
  resetPassportForTests();
  calls = [];
});

afterEach(() => {
  setBackupFetchForTests(null);
  vi.restoreAllMocks();
});

async function turnOn(): Promise<string> {
  serve(() => Response.json({ phrase: PHRASE, passport: state(["JP"]) }, { status: 201 }));
  const res = await enableBackup("turnstile-token");
  if (!res.ok) throw new Error(res.reason);
  return res.phrase;
}

describe("Passport backup on the device", () => {
  it("turns on with the device's stamps and nickname; the phrase is returned once and stored nowhere", async () => {
    addStamp(stamp("JP"));
    setPassportNickname("Aki");
    serve(() =>
      Response.json({ phrase: PHRASE, passport: state(["JP", "BR"], "Aki") }, { status: 201 }),
    );
    const res = await enableBackup("turnstile-token");
    expect(res).toEqual({ ok: true, phrase: PHRASE });
    expect(calls).toEqual([
      {
        method: "POST",
        path: "/api/passport",
        body: { turnstileToken: "turnstile-token", stamps: [stamp("JP")], nickname: "Aki" },
      },
    ]);
    const now = readPassport();
    expect(now.backup).toEqual({
      on: true,
      stampsPending: false,
      nicknamePending: false,
      lost: false,
    });
    // The device keeps its own JP stamp and gains BR from the backup, not marked new.
    expect(now.stamps.JP).toBe(stamp("JP"));
    expect(now.stamps.BR).toBe(stamp("BR", 1_765_000_000_999));
    expect(now.unseen).toEqual(["JP"]);
    const stored = localStorage.getItem(PASSPORT_STORAGE_KEY) ?? "";
    expect(stored).not.toContain(PHRASE);
    expect(stored).not.toMatch(/token|phrase|passportId/i);
  });

  it("uploads a new stamp or nickname, and keeps the queue across a failure and a reload", async () => {
    await turnOn();
    serve(() => error("service_unavailable", 503));
    addStamp(stamp("KR"));
    setPassportNickname("Ren");
    expect(await syncPassport()).toEqual({ ok: false, reason: "unavailable" });
    expect(readPassport().backup).toMatchObject({
      on: true,
      stampsPending: true,
      nicknamePending: true,
    });

    // Offline: the queue survives.
    serve(() => Promise.reject(new TypeError("offline")));
    expect(await syncPassport()).toEqual({ ok: false, reason: "unavailable" });

    // Reload: the queue is still in localStorage and is sent on next use.
    resetPassportForTests();
    expect(readPassport().backup).toMatchObject({ stampsPending: true, nicknamePending: true });
    calls = [];
    serve(() => Response.json({ passport: state(["JP", "KR"], "Ren") }));
    expect(await syncPassport()).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/api/passport" });
    // Every stamp of the device is sent: the server merges idempotently.
    expect(calls[0]?.body).toEqual({
      stamps: [stamp("JP", 1_765_000_000_999), stamp("KR")],
      nickname: "Ren",
    });
    expect(readPassport().backup).toMatchObject({ stampsPending: false, nicknamePending: false });

    // Nothing queued: no request.
    expect(await syncPassport()).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
  });

  it("shares one request between concurrent syncs and keeps changes made meanwhile queued", async () => {
    await turnOn();
    addStamp(stamp("KR"));
    calls = [];
    let release: () => void = () => {};
    serve(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(Response.json({ passport: state(["JP", "KR"]) }));
        }),
    );
    const first = syncPassport();
    const second = syncPassport();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    addStamp(stamp("NZ"));
    release();
    expect(await first).toEqual({ ok: true });
    expect(await second).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(readPassport().backup.stampsPending).toBe(true);
  });

  it("does nothing while the backup is off", async () => {
    serve(() => {
      throw new Error("no request expected");
    });
    addStamp(stamp("JP"));
    expect(await syncPassport()).toEqual({ ok: true });
    expect(await pullPassport()).toEqual({ ok: true });
    expect(calls).toEqual([]);
    expect(readPassport().backup.stampsPending).toBe(false);
  });

  it("turns the backup off and never re-creates it when the server no longer knows the device", async () => {
    await turnOn();
    addStamp(stamp("KR"));
    serve(() => error("passport_signed_out", 401));
    expect(await syncPassport()).toEqual({ ok: false, reason: "signed_out" });
    expect(readPassport().backup).toEqual({
      on: false,
      stampsPending: false,
      nicknamePending: false,
      lost: true,
    });
    // The collection stays on the device; later stamps do not reach any server.
    expect(Object.keys(readPassport().stamps).sort()).toEqual(["JP", "KR"]);
    calls = [];
    addStamp(stamp("NZ"));
    expect(await syncPassport()).toEqual({ ok: true });
    expect(await pullPassport()).toEqual({ ok: true });
    expect(calls).toEqual([]);
  });

  it("restores with a phrase, merging this device's stamps; the backup's nickname wins", async () => {
    addStamp(stamp("NZ"));
    setPassportNickname("Local");
    serve(() => Response.json({ passport: state(["JP", "NZ"], "Aki") }));
    expect(await restoreBackup(PHRASE, "turnstile-token")).toEqual({ ok: true });
    expect(calls[0]).toEqual({
      method: "POST",
      path: "/api/passport/restore",
      body: { turnstileToken: "turnstile-token", phrase: PHRASE, stamps: [stamp("NZ")] },
    });
    expect(readPassport().nickname).toBe("Aki");
    expect(Object.keys(readPassport().stamps).sort()).toEqual(["JP", "NZ"]);
    expect(localStorage.getItem(PASSPORT_STORAGE_KEY)).not.toContain(PHRASE);

    resetPassportForTests();
    localStorage.clear();
    serve(() => error("recovery_failed", 403));
    expect(await restoreBackup("wrong", "t")).toEqual({ ok: false, reason: "recovery_failed" });
    expect(readPassport().backup.on).toBe(false);
    serve(() => error("turnstile_failed", 403));
    expect(await restoreBackup(PHRASE, "t")).toEqual({ ok: false, reason: "turnstile" });
  });

  it("pulls, reissues, signs out and deletes", async () => {
    await turnOn();
    serve(() => Response.json({ passport: state(["JP", "US"], "Ren") }));
    expect(await pullPassport()).toEqual({ ok: true });
    expect(readPassport().nickname).toBe("Ren");
    expect(calls.at(-1)).toMatchObject({ method: "GET", path: "/api/passport" });

    serve(() =>
      Response.json({ phrase: "NEWPHRASE0123456789ABCDEFG", passport: state(["JP", "US"]) }),
    );
    expect(await reissuePhrase()).toEqual({ ok: true, phrase: "NEWPHRASE0123456789ABCDEFG" });
    expect(calls.at(-1)).toMatchObject({ method: "POST", path: "/api/passport/recovery" });

    serve(() => new Response(null, { status: 204 }));
    expect(await signOutDevice()).toEqual({ ok: true });
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/api/passport/session" });
    expect(readPassport().backup.on).toBe(false);

    await turnOn();
    serve(() => new Response(null, { status: 204 }));
    expect(await deleteBackup()).toEqual({ ok: true });
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/api/passport" });
    expect(readPassport().backup).toMatchObject({ on: false, lost: false });
    expect(Object.keys(readPassport().stamps)).toContain("JP");

    // A failed delete keeps the backup on, so the user can try again.
    await turnOn();
    serve(() => error("service_unavailable", 503));
    expect(await deleteBackup()).toEqual({ ok: false, reason: "unavailable" });
    expect(readPassport().backup.on).toBe(true);
  });

  it("reads the PASS-02 format as no nickname and backup off, and drops an invalid nickname", () => {
    const v1 = {
      v: 1,
      collect: true,
      shareCountry: false,
      stamps: { JP: stamp("JP") },
      unseen: [],
    };
    const read = parsePassport(JSON.stringify(v1));
    expect(read.nickname).toBeNull();
    expect(read.backup.on).toBe(false);
    expect(read.stamps.JP).toBe(stamp("JP"));
    const bad = parsePassport(
      JSON.stringify({ ...v1, v: 2, nickname: " x", backup: { on: "yes" } }),
    );
    expect(bad.nickname).toBeNull();
    expect(bad.backup.on).toBe(false);
    expect(setPassportNickname(" padded")).toBe(false);
  });
});
