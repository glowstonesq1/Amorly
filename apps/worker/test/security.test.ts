import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ipKey } from "../src/ratelimit";
import { advance, call, create, createBody, dumpStorage, getView, intent, join, openSocket, pair, patchRoad, spaceStub, webp, ORIGIN } from "./helpers";
import { SELF } from "cloudflare:test";

afterEach(() => vi.restoreAllMocks());

describe("WebSocket tickets", () => {
  it("are single use, short lived, hashed, and need auth", async () => {
    const { a, spaceId } = await pair();
    expect((await call("POST", "/api/space/ws-ticket", { creds: { spaceId, token: "0".repeat(64) } })).status).toBe(401);
    const t = (await call("POST", "/api/space/ws-ticket", { creds: a })).json.ticket as string;
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect((await dumpStorage(spaceId)).text).not.toContain(t);

    const open = (ticket: string) =>
      SELF.fetch(new Request(`${ORIGIN}/api/space/ws?ticket=${spaceId}.${ticket}`, { headers: { Upgrade: "websocket" } }));
    const ok = await open(t);
    expect(ok.status).toBe(101);
    ok.webSocket!.accept();
    ok.webSocket!.close();
    expect((await open(t)).status).toBe(401); // single use

    const t2 = (await call("POST", "/api/space/ws-ticket", { creds: a })).json.ticket as string;
    await advance(spaceId, 31_000);
    expect((await open(t2)).status).toBe(401); // 30 s TTL
    // a ticket for another Space does not work here, and ?auth= still works (deprecated)
    expect((await open("1".repeat(64))).status).toBe(401);
    const legacy = await openSocket(a);
    expect(legacy.ws).not.toBeNull();
  });
});

describe("push allowlist and spam control", () => {
  it("only accepts known push services", async () => {
    const { a } = await pair();
    const sub = (endpoint: string) => call("POST", "/api/space/push", { creds: a, body: { endpoint } });
    for (const bad of [
      "https://evil.example/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://notfcm.googleapis.com.example/x",
      "https://xpush.apple.com.evil/x",
      "http://fcm.googleapis.com/x",
      "https://127.0.0.1/x",
    ]) {
      const r = await sub(bad);
      expect(r.status, bad).toBe(400);
      expect(r.json.error).toBe("bad_request");
    }
    for (const good of [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://web.push.apple.com/x",
      "https://wns2-par02p.notify.windows.com/x",
    ]) {
      expect((await sub(good)).status, good).toBe(200);
    }
  });

  it("sends at most one push per recipient per 10 minutes; a repeated KEEP_GOING is silent", async () => {
    const hits: string[] = [];
    const real = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url.startsWith("https://fcm.googleapis.com/")) {
        hits.push(url);
        return new Response(null, { status: 201 });
      }
      return real(input as RequestInfo, init);
    });
    const { a, b } = await pair();
    await call("POST", "/api/space/push", { creds: a, body: { endpoint: "https://fcm.googleapis.com/fcm/send/a" } });
    await intent(b, { type: "ROLL" });
    await vi.waitFor(() => expect(hits.length).toBe(1));
    await intent(b, { type: "DAILY_ANSWER", answer: { kind: "text", text: "hi" } });
    await intent(b, { type: "THINKING_OF_YOU" });
    await new Promise((r) => setTimeout(r, 50));
    expect(hits.length).toBe(1); // inside the cooldown

    await advance(a.spaceId, 11 * 60_000);
    await intent(b, { type: "KEEP_GOING" }); // first tap notifies
    await vi.waitFor(() => expect(hits.length).toBe(2));
    await advance(a.spaceId, 11 * 60_000);
    const sock = await openSocket(a);
    await vi.waitFor(() => expect(sock.msgs.length).toBe(1));
    const again = await intent(b, { type: "KEEP_GOING" }); // already recorded: no-op
    expect(again.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(hits.length).toBe(2);
    expect(sock.msgs.length).toBe(1); // no broadcast either
    sock.ws!.close();
  });
});

describe("blob storage limits", () => {
  it("caps blobs per slot at 300", async () => {
    const { spaceId } = await pair();
    const stub = spaceStub(spaceId);
    const buf = webp(50).buffer as ArrayBuffer;
    for (let i = 0; i < 300; i++) expect((await stub.putBlob(0, buf)).ok, String(i)).toBe(true);
    expect(await stub.putBlob(0, buf)).toEqual({ ok: false, error: "bad_request" });
    expect((await stub.putBlob(1, buf)).ok).toBe(true); // the other slot has its own count
  });

  it("caps a Space at 50 MB", { timeout: 60_000 }, async () => {
    const { spaceId } = await pair();
    const stub = spaceStub(spaceId);
    const big = webp(200 * 1024).buffer as ArrayBuffer;
    for (let i = 0; i < 256; i++) expect((await stub.putBlob(i % 2 === 0 ? 0 : 1, big)).ok, String(i)).toBe(true); // exactly 50 MB
    expect(await stub.putBlob(1, webp(20).buffer as ArrayBuffer)).toEqual({ ok: false, error: "bad_request" });
  });

  it("deletes unreferenced uploads after an hour, keeps referenced ones", async () => {
    const { a } = await pair();
    const lost = (await call("POST", "/api/space/blob", { creds: a, raw: webp(80) })).json.blobId;
    const kept = (await call("POST", "/api/space/blob", { creds: a, raw: webp(81) })).json.blobId;
    await patchRoad(a.spaceId, (r) => (r.partners[0].pending = { type: "tile", tileId: "window-view", kind: "moment" }));
    await intent(a, { type: "CONTINUE", answer: { kind: "photo", blobId: kept } });
    await advance(a.spaceId, 59 * 60_000);
    expect((await call("GET", `/api/space/blob/${lost}`, { creds: a })).status).toBe(200);
    await advance(a.spaceId, 2 * 60_000);
    expect(await runDurableObjectAlarm(spaceStub(a.spaceId))).toBe(true);
    expect((await call("GET", `/api/space/blob/${lost}`, { creds: a })).status).toBe(404);
    expect((await call("GET", `/api/space/blob/${kept}`, { creds: a })).status).toBe(200);
  });

  it("serves blobs with Cache-Control private, no-store", async () => {
    const { a } = await pair();
    const id = (await call("POST", "/api/space/blob", { creds: a, raw: webp(80) })).json.blobId;
    expect((await call("GET", `/api/space/blob/${id}`, { creds: a })).res.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("rate-limit keys", () => {
  it("keys IPv6 by /64", () => {
    expect(ipKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(ipKey("2001:DB8:1:2::1"));
    expect(ipKey("2001:db8:1:3::1")).not.toBe(ipKey("2001:db8:1:2::1"));
    expect(ipKey("203.0.113.9")).toBe("203.0.113.9");
  });

  it("one IPv6 /64 shares a single creation budget", async () => {
    const post = (ip: string) => call("POST", "/api/spaces", { body: createBody(), ip });
    // five different hosts in 2001:db8:77:9::/64
    for (let i = 1; i <= 5; i++) expect((await post(`2001:db8:77:9::${i}`)).status).toBe(201);
    expect((await post("2001:db8:77:9:ffff::1")).status).toBe(429);
  });

  it("has a global pair-attempt limit of 600 per 10 minutes", async () => {
    const g = env.RATELIMIT.get(env.RATELIMIT.idFromName("global"));
    for (let i = 0; i < 600; i++) await g.hit(600, 600_000);
    const r = await join("AAAA-AAAA");
    expect(r.status).toBe(429);
    expect(r.json).toEqual({ ok: false, error: "rate_limited" });
    await runInDurableObject(g as unknown as DurableObjectStub, async (_i: unknown, s: DurableObjectState) => {
      await s.storage.deleteAll(); // do not starve the other tests in this file
    });
  });
});

describe("input hygiene", () => {
  it("rounds Partner coordinates to one decimal", async () => {
    const { a } = await pair();
    const r = await intent(a, { type: "SET_PROFILE", lat: 18.5678, lon: -73.8421, city: "Pune" });
    expect(r.json.view.partners[0]).toMatchObject({ lat: 18.6, lon: -73.8 });
  });

  it("strips control and format characters from names, city, companion name and text answers", async () => {
    const dirty = "A​s\u0007h‮a\u0000";
    const { made } = await create({ displayName: dirty });
    const a = { spaceId: made.spaceId, token: made.token, partner: 0 as const };
    expect((await getView(a)).partners[0].name).toBe("Asha");
    expect((await create({ displayName: "​​" })).status).toBe(400); // nothing left
    const j = await join(made.code, { displayName: "B\u0001en⁦" });
    const b = { spaceId: made.spaceId, token: j.json.token, partner: 1 as const };
    expect((await getView(b)).partners[1].name).toBe("Ben");

    const p = await intent(a, { type: "SET_PROFILE", name: "As​ha K", city: "Pu\u0085ne‏" });
    expect(p.json.view.partners[0]).toMatchObject({ name: "Asha K", city: "Pune" });

    await patchRoad(a.spaceId, (r) => {
      r.companion = { stage: 0, nameRef: null };
      r.partners[0].pending = { type: "companion", stage: 0 };
    });
    expect((await intent(a, { type: "NAME_COMPANION", name: "Mo​chi\u0007" })).json.view.companionName).toBe("Mochi");

    await patchRoad(a.spaceId, (r) => (r.partners[0].pending = { type: "tile", tileId: "window-view", kind: "moment" }));
    const c = await intent(a, { type: "CONTINUE", answer: { kind: "text", text: "the​ roof\u0007tops" } });
    expect(c.json.view.story.at(-1).answers["0"]).toEqual({ kind: "text", text: "the rooftops" });
  });

  it("adds nosniff and no-referrer to every API response", async () => {
    const { a } = await pair();
    const rs = [
      await call("GET", "/api/space", { creds: a }),
      await call("GET", "/api/space"),
      await call("GET", "/api/vapid"),
      await call("GET", "/api/nope"),
      await call("POST", "/api/space/end", { creds: { spaceId: "0".repeat(64), token: "0".repeat(64) } }),
    ];
    for (const r of rs) {
      expect(r.res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.res.headers.get("referrer-policy")).toBe("no-referrer");
    }
  });
});
