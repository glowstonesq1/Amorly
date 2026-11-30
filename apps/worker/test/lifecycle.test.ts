import { runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { advance, patchRoad, call, create, dumpStorage, getView, intent, join, openSocket, pair, spaceStub, webp, type Creds } from "./helpers";

const DAY = 86_400_000;

async function pushSpy() {
  const hits: string[] = [];
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    if (url.startsWith("https://fcm.googleapis.com/")) {
      expect(init?.body ?? null).toBeNull();
      hits.push(url);
      return new Response(null, { status: 201 });
    }
    return real(input as RequestInfo, init);
  });
  return hits;
}

async function toGrace(c: Creds, expiresAt: number) {
  await advance(c.spaceId, expiresAt - Date.now() + 1000);
  expect(await runDurableObjectAlarm(spaceStub(c.spaceId))).toBe(true);
}

afterEach(() => vi.restoreAllMocks());

describe("life of a Space", () => {
  it("pushes at 48 h and 24 h before expiry, content-free, to both Partners", async () => {
    const hits = await pushSpy();
    const { a, b } = await pair({ duration: 7 });
    await call("POST", "/api/space/push", { creds: a, body: { endpoint: "https://fcm.googleapis.com/a" } });
    await call("POST", "/api/space/push", { creds: b, body: { endpoint: "https://fcm.googleapis.com/b" } });
    const { expiresAt } = await getView(a);

    await advance(a.spaceId, expiresAt! - 47 * 3600_000 - Date.now());
    expect(await runDurableObjectAlarm(spaceStub(a.spaceId))).toBe(true);
    await vi.waitFor(() => expect(hits.sort()).toEqual(["https://fcm.googleapis.com/a", "https://fcm.googleapis.com/b"]));

    await advance(a.spaceId, 23 * 3600_000);
    expect(await runDurableObjectAlarm(spaceStub(a.spaceId))).toBe(true);
    await vi.waitFor(() => expect(hits.length).toBe(4));
    expect((await getView(a)).status).toBe("active");
  });

  it("Expiry makes the Space read-only for seven days; Keepsake data stays readable", async () => {
    const { a, b } = await pair({ duration: 7 });
    const up = await call("POST", "/api/space/blob", { creds: a, raw: webp(80) });
    await patchRoad(a.spaceId, (r) => (r.partners[0].pending = { type: "tile", tileId: "window-view", kind: "moment" }));
    expect((await intent(a, { type: "CONTINUE", answer: { kind: "photo", blobId: up.json.blobId } })).status).toBe(200); // referenced blobs are kept
    const v0 = await getView(a);
    await toGrace(a, v0.expiresAt!);

    const v = await getView(b);
    expect(v.status).toBe("grace");
    expect(v.graceEndsAt).toBe(v0.expiresAt! + 7 * DAY);
    for (const i of [{ type: "ROLL" }, { type: "CHOOSE", option: 0 }, { type: "CONTINUE" }, { type: "DAILY_ANSWER", answer: { kind: "text", text: "x" } }, { type: "THINKING_OF_YOU" }, { type: "SET_PROFILE", name: "Z" }, { type: "REINVITE" }, { type: "NAME_COMPANION", name: "Z" }]) {
      const r = await intent(b, i);
      expect(r.status, i.type).toBe(403);
      expect(r.json, i.type).toEqual({ ok: false, error: "read_only" });
    }
    expect((await call("POST", "/api/space/blob", { creds: a, raw: webp(80) })).json.error).toBe("read_only");
    expect((await call("GET", `/api/space/blob/${up.json.blobId}`, { creds: b })).status).toBe(200);
    expect((await call("GET", "/api/space", { creds: a })).status).toBe(200);
  });

  it("Renewal needs both Partners; one tap alone does nothing", async () => {
    const { a, b } = await pair({ duration: 7 });
    const before = (await getView(a)).expiresAt!;
    const one = await intent(a, { type: "KEEP_GOING" });
    expect(one.json.view.keepGoing).toEqual([0]);
    expect(one.json.view.expiresAt).toBe(before);
    expect((await intent(a, { type: "KEEP_GOING" })).json.view.keepGoing).toEqual([0]); // twice by the same Partner is still one
    expect((await getView(a)).expiresAt).toBe(before);

    const two = await intent(b, { type: "KEEP_GOING" });
    expect(two.json.view.keepGoing).toEqual([]);
    expect(two.json.view.status).toBe("active");
    expect(two.json.view.expiresAt).toBe(before + 7 * DAY);
  });

  it("Renewal during the Grace Period reopens the Space", async () => {
    const { a, b } = await pair({ duration: 30 });
    await toGrace(a, (await getView(a)).expiresAt!);
    expect((await intent(a, { type: "KEEP_GOING" })).status).toBe(200); // the one write allowed
    expect((await getView(b)).status).toBe("grace");
    const done = await intent(b, { type: "KEEP_GOING" });
    const v = done.json.view;
    expect(v.status).toBe("active");
    expect(v.graceEndsAt).toBeNull();
    expect(v.keepGoing).toEqual([]);
    expect(v.expiresAt).toBeGreaterThan(Date.now() + 29 * DAY);
    expect((await intent(a, { type: "ROLL" })).status).toBe(200);
  });

  it("open-ended Spaces never expire and cannot be renewed", async () => {
    const { a } = await pair({ duration: null });
    expect((await getView(a)).expiresAt).toBeNull();
    await advance(a.spaceId, 400 * DAY);
    expect((await getView(a)).status).toBe("active");
    expect((await intent(a, { type: "KEEP_GOING" })).json.error).toBe("bad_request");
    expect((await dumpStorage(a.spaceId)).alarm).toBeNull(); // nothing scheduled
  });

  it("the end of the Grace Period deletes everything", async () => {
    const { a, b } = await pair({ duration: 7 });
    await toGrace(a, (await getView(a)).expiresAt!);
    const { graceEndsAt } = await getView(a);
    const sock = await openSocket(b);
    await advance(a.spaceId, graceEndsAt! - Date.now() + 1000);
    expect(await runDurableObjectAlarm(spaceStub(a.spaceId))).toBe(true);
    const d = await dumpStorage(a.spaceId);
    expect(d).toMatchObject({ tables: 0, keys: 0, alarm: null });
    expect((await call("GET", "/api/space", { creds: a })).json).toEqual({ ok: false, error: "unauthorized" });
    expect(await sock.closed).toBeGreaterThan(0);
    expect(sock.msgs.at(-1)).toEqual({ type: "ended" });
  });

  it("a late alarm never shows stale state: requests settle due events themselves", async () => {
    const { a } = await pair({ duration: 7 });
    await advance(a.spaceId, 8 * DAY);
    expect((await getView(a)).status).toBe("grace");
    await advance(a.spaceId, 8 * DAY);
    expect((await call("GET", "/api/space", { creds: a })).status).toBe(401);
  });

  it("Ending a Space deletes everything for both, tells open sockets, and later requests are 401", async () => {
    const { a, b } = await pair();
    await call("POST", "/api/space/push", { creds: a, body: { endpoint: "https://fcm.googleapis.com/a" } });
    await call("POST", "/api/space/blob", { creds: a, raw: webp(80) });
    await intent(a, { type: "REINVITE" });
    const sock = await openSocket(b);
    const end = await call("POST", "/api/space/end", { creds: a });
    expect(end.status).toBe(204);
    const d = await dumpStorage(a.spaceId);
    expect(d).toMatchObject({ tables: 0, keys: 0, alarm: null });
    expect(d.text).toBe("");
    for (const c of [a, b]) {
      const r = await call("GET", "/api/space", { creds: c });
      expect(r.status).toBe(401);
      expect(r.json).toEqual({ ok: false, error: "unauthorized" });
    }
    expect(sock.msgs.at(-1)).toEqual({ type: "ended" });
    expect((await openSocket(b)).ws).toBeNull();
    // still empty after the objects restart
    const { evictDurableObject } = await import("cloudflare:test");
    await evictDurableObject(spaceStub(a.spaceId));
    expect(await dumpStorage(a.spaceId)).toMatchObject({ tables: 0, keys: 0 });
    expect((await call("POST", "/api/space/intent", { creds: b, body: { id: "abcdefgh1", type: "ROLL" } })).status).toBe(401);
  });

  it("an open invite code dies with the Space", async () => {
    const { a } = await pair();
    const code = (await intent(a, { type: "REINVITE" })).json.view.pendingInvite.code;
    await call("POST", "/api/space/end", { creds: a });
    expect((await join(code)).json).toEqual({ ok: false, error: "code_invalid" });
  });

  it("an unjoined Space stays waiting after its code expires, can mint a fresh code, and is deleted after 7 days", async () => {
    const { made, a } = await (async () => {
      const r = await create();
      return { made: r.made, a: { spaceId: r.made.spaceId, token: r.made.token, partner: 0 as const } };
    })();
    await advance(made.spaceId, 11 * 60_000);
    expect(await runDurableObjectAlarm(spaceStub(made.spaceId))).toBe(true);
    const v = await getView(a);
    expect(v.status).toBe("waiting");
    expect(v.pendingInvite).toBeNull();
    expect((await join(made.code)).json.error).toBe("code_invalid");

    const fresh = (await intent(a, { type: "REINVITE" })).json.view.pendingInvite;
    expect(fresh.code).not.toBe(made.code);
    // a second REINVITE replaces the first code
    const fresh2 = (await intent(a, { type: "REINVITE" })).json.view.pendingInvite;
    expect(fresh2.code).not.toBe(fresh.code);
    expect((await join(fresh.code)).json.error).toBe("code_invalid");
    const j = await join(fresh2.code);
    expect(j.status).toBe(201);
    expect((await getView(a)).status).toBe("active");

    // the other Partner cannot mint codes while waiting; a Space with a full roster does not use the waiting path
    const w = await create();
    const b = { spaceId: w.made.spaceId, token: w.made.token, partner: 0 as const };
    await advance(w.made.spaceId, 7 * DAY + 1000);
    expect(await runDurableObjectAlarm(spaceStub(w.made.spaceId))).toBe(true);
    expect(await dumpStorage(w.made.spaceId)).toMatchObject({ tables: 0, keys: 0, alarm: null });
    expect((await call("GET", "/api/space", { creds: b })).status).toBe(401);
  });

  it("a re-invite code that expires unused is removed from the view and storage", async () => {
    const { a, spaceId } = await pair();
    const code = (await intent(a, { type: "REINVITE" })).json.view.pendingInvite.code;
    expect((await dumpStorage(spaceId)).text).toContain(code.replace("-", ""));
    await advance(spaceId, 11 * 60_000);
    expect((await getView(a)).pendingInvite).toBeNull();
    expect((await dumpStorage(spaceId)).text).not.toContain(code.replace("-", ""));
  });
});
