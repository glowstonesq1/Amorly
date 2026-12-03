import { runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, getView, intent, pair, patchRoad, spaceStub, webp, type Creds } from "./helpers";

const MOMENT = { type: "tile", tileId: "window-view", kind: "moment" };

describe("Moment tiles", () => {
  it("need an answer, store it under the Story Entry, and hide it from the other Partner until they answer", async () => {
    const { a, b } = await pair();
    await patchRoad(a.spaceId, (r) => (r.partners[0].pending = MOMENT));

    expect((await intent(a, { type: "CONTINUE" })).json).toEqual({ ok: false, error: "bad_request" });
    expect((await intent(a, { type: "CONTINUE", answer: { kind: "choice", index: 0 } })).json.error).toBe("bad_request");
    expect((await intent(a, { type: "CONTINUE", answer: { kind: "text", text: "x".repeat(141) } })).json.error).toBe("bad_request");
    expect((await intent(a, { type: "CONTINUE", answer: { kind: "photo", blobId: "0".repeat(32) } })).json.error).toBe("bad_request");
    expect((await getView(a)).road.partners[0].pending).not.toBeNull(); // nothing consumed by the failures

    const ok = await intent(a, { type: "CONTINUE", answer: { kind: "text", text: "  the rooftops  " } });
    expect(ok.status).toBe(200);
    const entry = ok.json.view.story.find((s: { kind: string }) => s.kind === "tile");
    expect(entry.answers).toEqual({ "0": { kind: "text", text: "the rooftops" } });

    // B cannot see A's answer yet
    const vb = (await getView(b)).story.find((s) => s.seq === entry.seq)!;
    expect(vb.answers).toBeUndefined();

    // A cannot answer their own, B answers once
    expect((await intent(a, { type: "MOMENT_ANSWER", seq: entry.seq, answer: { kind: "text", text: "me" } })).json.error).toBe("bad_request");
    const ans = await intent(b, { type: "MOMENT_ANSWER", seq: entry.seq, answer: { kind: "text", text: "the sea" } });
    expect(ans.status).toBe(200);
    expect((await intent(b, { type: "MOMENT_ANSWER", seq: entry.seq, answer: { kind: "text", text: "again" } })).json.error).toBe("bad_request");
    const bothB = (await getView(b)).story.find((s) => s.seq === entry.seq)!;
    expect(bothB.answers).toEqual({ "0": { kind: "text", text: "the rooftops" }, "1": { kind: "text", text: "the sea" } });
    const bothA = (await getView(a)).story.find((s) => s.seq === entry.seq)!;
    expect(bothA.answers?.[1]).toEqual({ kind: "text", text: "the sea" });
  });

  it("MOMENT_ANSWER refuses entries that are not Moment tiles", async () => {
    const { a, b } = await pair();
    await patchRoad(a.spaceId, (r) => (r.partners[0].pending = { type: "tile", tileId: "x", kind: "milestone" }));
    const c = await intent(a, { type: "CONTINUE" });
    const seq = c.json.view.story[0].seq;
    expect((await intent(b, { type: "MOMENT_ANSWER", seq, answer: { kind: "text", text: "hi" } })).json.error).toBe("bad_request");
    expect((await intent(b, { type: "MOMENT_ANSWER", seq: 999, answer: { kind: "text", text: "hi" } })).json.error).toBe("bad_request");
  });

  it("a photo answer must reference an uploaded image", async () => {
    const { a } = await pair();
    const up = await call("POST", "/api/space/blob", { creds: a, raw: webp(100) });
    expect(up.status).toBe(201);
    await patchRoad(a.spaceId, (r) => (r.partners[0].pending = MOMENT));
    const ok = await intent(a, { type: "CONTINUE", answer: { kind: "photo", blobId: up.json.blobId } });
    expect(ok.status).toBe(200);
  });
});

describe("Companion", () => {
  it("naming stores a text blob and the view resolves it", async () => {
    const { a, b } = await pair();
    await patchRoad(a.spaceId, (r) => {
      r.companion = { stage: 0, nameRef: null };
      r.partners[0].pending = { type: "companion", stage: 0 };
      r.partners[1].pending = { type: "companion", stage: 0 };
    });
    expect((await intent(a, { type: "NAME_COMPANION", name: "  " })).json.error).toBe("bad_request");
    const named = await intent(a, { type: "NAME_COMPANION", name: "Mochi" });
    expect(named.status).toBe(200);
    expect(named.json.view.companionName).toBe("Mochi");
    expect(named.json.view.road.companion.nameRef).toMatch(/^[0-9a-f]{32}$/);
    expect((await getView(b)).companionName).toBe("Mochi");
    // the name blob is not downloadable as an image
    const ref = named.json.view.road.companion.nameRef;
    expect((await call("GET", `/api/space/blob/${ref}`, { creds: a })).status).toBe(404);
    // first name wins
    expect((await intent(b, { type: "NAME_COMPANION", name: "Other" })).json.error).toBe("wrong_action_for_pending");
  });
});

describe("Daily Moment", () => {
  it("hides their answer until I have answered, checks the prompt type", async () => {
    const { a, b } = await pair({ tone: "playful" });
    const va = await getView(a);
    expect(va.daily.promptId).toBe("breakfast-honestly"); // a "line" prompt on day 0
    expect(va.daily.mine).toBeNull();

    expect((await intent(a, { type: "DAILY_ANSWER", answer: { kind: "choice", index: 1 } })).json.error).toBe("bad_request");
    expect((await intent(a, { type: "DAILY_ANSWER", answer: { kind: "text", text: "x".repeat(141) } })).json.error).toBe("bad_request");
    expect((await intent(a, { type: "DAILY_ANSWER", answer: { kind: "song", url: "https://example.com/s" } })).json.error).toBe("bad_request");

    expect((await intent(a, { type: "DAILY_ANSWER", answer: { kind: "text", text: "toast and tea" } })).status).toBe(200);
    expect((await intent(a, { type: "DAILY_ANSWER", answer: { kind: "text", text: "again" } })).json.error).toBe("bad_request");

    const vb1 = await getView(b);
    expect(vb1.daily.theyAnswered).toBe(true);
    expect(vb1.daily.mine).toBeNull();
    expect(vb1.daily.theirs).toBeNull(); // gated at the API, not just the UI
    expect(JSON.stringify(vb1)).not.toContain("toast and tea");

    await intent(b, { type: "DAILY_ANSWER", answer: { kind: "text", text: "cereal" } });
    const vb2 = await getView(b);
    expect(vb2.daily.theirs).toEqual({ kind: "text", text: "toast and tea" });
    expect((await getView(a)).daily.theirs).toEqual({ kind: "text", text: "cereal" });
  });

  it("sweet Spaces only get sweet prompts", async () => {
    const { a } = await pair({ tone: "sweet" });
    const id = (await getView(a)).daily.promptId;
    const { pack } = await import("../src/pack");
    expect(pack.daily.find((d) => d.id === id)?.tone).toBe("sweet");
  });
});

describe("blobs", () => {
  it("rejects oversized and non-image uploads, accepts and serves WebP", async () => {
    const { a, b } = await pair();
    const big = webp(200 * 1024 + 1);
    expect((await call("POST", "/api/space/blob", { creds: a, raw: big })).json).toEqual({ ok: false, error: "bad_request" });
    expect((await call("POST", "/api/space/blob", { creds: a, raw: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9]) })).status).toBe(400);
    expect((await call("POST", "/api/space/blob", { creds: a, raw: new Uint8Array(0) })).status).toBe(400);
    const exact = await call("POST", "/api/space/blob", { creds: a, raw: webp(200 * 1024) });
    expect(exact.status).toBe(201);
    const src = webp(300);
    src[20] = 7;
    const up = await call("POST", "/api/space/blob", { creds: a, raw: src });
    const got = await call("GET", `/api/space/blob/${up.json.blobId}`, { creds: b }); // either Partner can read
    expect(got.res.headers.get("content-type")).toBe("image/webp");
    expect(got.status).toBe(200);
    const other = await pair();
    expect((await call("GET", `/api/space/blob/${up.json.blobId}`, { creds: other.a })).status).toBe(404); // not in that Space
  });

  it("accepts JPEG (what iPhone Safari encodes) and serves it with its real type", async () => {
    const { a, b } = await pair();
    const jpeg = new Uint8Array(400);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
    const up = await call("POST", "/api/space/blob", { creds: a, raw: jpeg });
    expect(up.status).toBe(201);
    const got = await call("GET", `/api/space/blob/${up.json.blobId}`, { creds: b });
    expect(got.res.headers.get("content-type")).toBe("image/jpeg");
    // and it counts as a photo answer
    expect((await intent(a, { type: "POST", kind: "photo", blobId: up.json.blobId })).json.ok).toBe(true);
  });
});

describe("web push", () => {
  afterEach(() => vi.restoreAllMocks());

  async function subscribe(c: Creds, endpoint: string) {
    return call("POST", "/api/space/push", { creds: c, body: { endpoint, keys: { p256dh: "x", auth: "y" } } });
  }

  it("sends an empty body with a valid VAPID header, only when the other Partner has no open socket", async () => {
    const { a, b } = await pair();
    const seen: { url: string; init: RequestInit }[] = [];
    const real = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url.startsWith("https://fcm.googleapis.com/")) {
        seen.push({ url, init: init ?? {} });
        return new Response(null, { status: 201 });
      }
      return real(input as RequestInfo, init);
    });
    expect((await subscribe(a, "https://fcm.googleapis.com/fcm/send/abc")).status).toBe(200);
    expect((await call("POST", "/api/space/push", { creds: a, body: { endpoint: "http://insecure.example.test/x" } })).status).toBe(400);
    expect((await call("POST", "/api/space/push", { creds: a, body: { endpoint: "https://127.0.0.1/x" } })).status).toBe(400);

    await intent(b, { type: "ROLL" }); // concerns A
    await vi.waitFor(() => expect(seen.length).toBe(1));
    const { url, init } = seen[0]!;
    expect(url).toBe("https://fcm.googleapis.com/fcm/send/abc");
    expect(init.method).toBe("POST");
    expect(init.body ?? null).toBeNull(); // no payload, so no content can leak
    const h = new Headers(init.headers);
    expect(h.get("ttl")).toBeTruthy();
    const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h.get("authorization")!);
    expect(m).toBeTruthy();
    const { env } = await import("cloudflare:workers");
    expect(m![4]).toBe(env.VAPID_PUBLIC_KEY);
    const dec = (s: string) => JSON.parse(atob(s.replace(/-/g, "+").replace(/_/g, "/")));
    expect(dec(m![1]!)).toEqual({ typ: "JWT", alg: "ES256" });
    const claims = dec(m![2]!);
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toBe(env.VAPID_SUBJECT);
    expect(claims.exp).toBeGreaterThan(Date.now() / 1000);
    expect(claims.exp).toBeLessThanOrEqual(Date.now() / 1000 + 24 * 3600);
    // verify the signature with the public key
    const { fromBase64Url } = await import("../src/util");
    const pub = fromBase64Url(env.VAPID_PUBLIC_KEY);
    const key = await crypto.subtle.importKey("raw", pub, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const sig = fromBase64Url(m![3]!);
    expect(sig.length).toBe(64);
    const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, new TextEncoder().encode(`${m![1]}.${m![2]}`));
    expect(valid).toBe(true);

    // With A connected over a socket, no push is sent.
    const { openSocket } = await import("./helpers");
    const sock = await openSocket(a);
    await intent(b, { type: "THINKING_OF_YOU" });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen.length).toBe(1);
    expect(sock.msgs.some((x) => x.type === "thinking-of-you")).toBe(true);
    sock.ws!.close();
  });

  it("drops subscriptions the push service reports as gone", async () => {
    const { a, b } = await pair();
    let calls = 0;
    const real = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url.startsWith("https://fcm.googleapis.com/")) {
        calls++;
        return new Response(null, { status: 410 });
      }
      return real(input as RequestInfo, init);
    });
    await subscribe(a, "https://fcm.googleapis.com/gone");
    await intent(b, { type: "ROLL" });
    await vi.waitFor(() => expect(calls).toBe(1));
    await vi.waitFor(async () => {
      const n = await runInDurableObject(spaceStub(a.spaceId), async (_i, s) => s.storage.sql.exec("SELECT COUNT(*) c FROM push").one().c);
      expect(n).toBe(0);
    });
  });

  it("DELETE removes the subscription", async () => {
    const { a } = await pair();
    await subscribe(a, "https://fcm.googleapis.com/x");
    expect((await call("DELETE", "/api/space/push", { creds: a })).json).toEqual({ ok: true });
    const n = await runInDurableObject(spaceStub(a.spaceId), async (_i, s) => s.storage.sql.exec("SELECT COUNT(*) c FROM push").one().c);
    expect(n).toBe(0);
  });

  it("serves the public VAPID key", async () => {
    const r = await call("GET", "/api/vapid");
    expect(r.json.publicKey).toMatch(/^[\w-]{87}$/);
  });
});
