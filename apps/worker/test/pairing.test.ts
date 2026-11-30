import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CODE_ALPHABET } from "../src/pairing";
import { call, codeStub, create, createBody, dumpStorage, freshIp, getView, intent, join, pair, spaceStub } from "./helpers";
import { sha256Hex } from "../src/util";

describe("pairing", () => {
  it("create + join happy path", async () => {
    const { status, made } = await create();
    expect(status).toBe(201);
    expect(made.partner).toBe(0);
    expect(made.token).toMatch(/^[0-9a-f]{64}$/);
    expect(made.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    for (const ch of made.code.replace("-", "")) expect(CODE_ALPHABET).toContain(ch);
    expect(made.expiresAt).toBeGreaterThan(Date.now() + 9 * 60_000);
    expect(made.expiresAt).toBeLessThanOrEqual(Date.now() + 10 * 60_000);

    const a = { spaceId: made.spaceId, token: made.token, partner: 0 as const };
    const waiting = await getView(a);
    expect(waiting.status).toBe("waiting");
    expect(waiting.pendingInvite?.code).toBe(made.code);
    expect(waiting.partners[1].joined).toBe(false);

    // lower case and no dash are fine
    const j = await join(made.code.toLowerCase().replace("-", ""));
    expect(j.status).toBe(201);
    expect(j.json.partner).toBe(1);
    expect(j.json.spaceId).toBe(made.spaceId);
    const b = { spaceId: made.spaceId, token: j.json.token, partner: 1 as const };

    const va = await getView(a);
    const vb = await getView(b);
    expect(va.status).toBe("active");
    expect(va.me).toBe(0);
    expect(vb.me).toBe(1);
    expect(va.partners.map((p) => p.name)).toEqual(["Asha", "Ben"]);
    expect(va.pendingInvite).toBeNull();
    expect(vb.road.partners[1].tz).toBe("America/New_York");
    expect(va.road.partners[0].tz).toBe("Asia/Kolkata");
    expect(va.expiresAt).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  });

  it("two simultaneous redemptions of one code: exactly one succeeds", async () => {
    const { made } = await create();
    const [r1, r2] = await Promise.all([join(made.code, { displayName: "One" }), join(made.code, { displayName: "Two" })]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);
    const loser = r1.status === 400 ? r1 : r2;
    expect(loser.json).toEqual({ ok: false, error: "code_invalid" });
  });

  it("a code is dead after use; a third Partner cannot get in", async () => {
    const { a, code, spaceId } = await pair();
    const again = await join(code);
    expect(again.json).toEqual({ ok: false, error: "code_invalid" });
    // Even calling bind directly on a full Space for the empty-slot path is refused.
    const direct = await spaceStub(spaceId).bind(1, "join", "Eve", "UTC", true);
    expect(direct.ok).toBe(false);
    const v = await getView(a);
    expect(v.partners.map((p) => p.name)).toEqual(["Asha", "Ben"]);
  });

  it("a code is dead after its alarm fires and its storage is empty", async () => {
    const { made } = await create();
    const stub = await codeStub(made.code);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const keys = await runInDurableObject(stub, async (_i, s) => (await s.storage.list()).size);
    expect(keys).toBe(0);
    const j = await join(made.code);
    expect(j.json).toEqual({ ok: false, error: "code_invalid" });
  });

  it("an expired record is refused even before its alarm runs", async () => {
    const { made } = await create();
    const stub = await codeStub(made.code);
    await runInDurableObject(stub, async (_i, s) => {
      const rec = await s.storage.get<{ expiresAt: number }>("rec");
      await s.storage.put("rec", { ...rec, expiresAt: Date.now() - 1 });
    });
    expect((await join(made.code)).json.error).toBe("code_invalid");
  });

  it("only a hash of the code is stored by the Pairing Code DO", async () => {
    const { made } = await create();
    const stub = await codeStub(made.code);
    const dump = await runInDurableObject(stub, async (_i, s) => JSON.stringify([...(await s.storage.list()).entries()]));
    expect(dump).not.toContain(made.code.replace("-", ""));
    expect(dump).not.toContain(made.code);
    // The DO name is the hash, so the id differs from one derived from the plain code.
    expect(stub.id.toString()).not.toBe(env.PAIRING.idFromName(made.code.replace("-", "")).toString());
  });

  it("garbage and unknown codes all look the same", async () => {
    const bad = ["", "ABCD", "ABCD-EFG0", "ABCD-EFGH", "💥💥💥💥-💥💥💥💥"];
    for (const code of bad) {
      const r = await join(code);
      expect(r.status).toBe(400);
      expect(r.json).toEqual({ ok: false, error: "code_invalid" });
    }
  });

  it("rejects underage / malformed create and join bodies", async () => {
    for (const over of [{ adult: false }, { displayName: "" }, { displayName: "x".repeat(25) }, { tz: "Mars/Base" }, { duration: 5 }, { tone: "spicy" }]) {
      const r = await call("POST", "/api/spaces", { body: createBody(over) });
      expect(r.status, JSON.stringify(over)).toBe(400);
    }
    const { made } = await create();
    expect((await join(made.code, { adult: false })).json.error).toBe("bad_request");
    // a bad body does not burn the code
    expect((await join(made.code)).status).toBe(201);
  });
});

describe("access control", () => {
  it("wrong, missing, malformed, revoked and unknown-Space tokens get an identical 401", async () => {
    const { a, spaceId } = await pair();
    const flip = a.token.replace(/^./, a.token[0] === "0" ? "1" : "0");
    const unknownSpace = await create();
    const other = unknownSpace.made;
    const variants = [
      await call("GET", "/api/space", { creds: { spaceId, token: flip } }),
      await call("GET", "/api/space", { creds: { spaceId, token: "nope" } }),
      await call("GET", "/api/space", { creds: { spaceId: "0".repeat(64), token: a.token } }),
      await call("GET", "/api/space", { creds: { spaceId: "zz", token: a.token } }),
      await call("GET", "/api/space", { creds: { spaceId: other.spaceId, token: a.token } }), // token of another Space
      await call("GET", "/api/space"),
      await call("GET", "/api/space", { headers: { authorization: "Basic abc" } }),
    ];
    for (const v of variants) {
      expect(v.status).toBe(401);
      expect(v.text).toBe(JSON.stringify({ ok: false, error: "unauthorized" }));
    }
    for (const [m, p] of [["POST", "/api/space/intent"], ["POST", "/api/space/blob"], ["POST", "/api/space/end"], ["POST", "/api/space/push"], ["GET", "/api/space/ws"]] as const) {
      const r = await call(m, p, { creds: { spaceId, token: flip }, ...(m === "POST" ? { body: {} } : {}) });
      expect(r.text, `${m} ${p}`).toBe(JSON.stringify({ ok: false, error: "unauthorized" }));
    }
    // still works with the right token
    expect((await call("GET", "/api/space", { creds: a })).status).toBe(200);
  });

  it("stores only token hashes", async () => {
    const { a, b, spaceId } = await pair();
    const dump = await dumpStorage(spaceId);
    expect(dump.text).not.toContain(a.token);
    expect(dump.text).not.toContain(b.token);
    expect(dump.text).toContain(await sha256Hex(a.token));
    expect(dump.text).toContain(await sha256Hex(b.token));
  });

  it("the plaintext invite code disappears from storage once it is used", async () => {
    const { made } = await create();
    const before = await dumpStorage(made.spaceId);
    expect(before.text).toContain(made.code.replace("-", "")); // documented: the inviter-facing pending invite
    await join(made.code);
    const after = await dumpStorage(made.spaceId);
    expect(after.text).not.toContain(made.code.replace("-", ""));
  });

  it("rate limits Space creation and pairing attempts per IP, without storing the IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) expect((await call("POST", "/api/spaces", { body: createBody(), ip })).status).toBe(201);
    const sixth = await call("POST", "/api/spaces", { body: createBody(), ip });
    expect(sixth.status).toBe(429);
    expect(sixth.json).toEqual({ ok: false, error: "rate_limited" });
    expect(Number(sixth.res.headers.get("retry-after"))).toBeGreaterThan(0);

    const ip2 = freshIp();
    for (let i = 0; i < 10; i++) expect((await join("AAAA-AAAA", {}, ip2)).status).toBe(400);
    expect((await join("AAAA-AAAA", {}, ip2)).status).toBe(429);

    const ids = await (await import("cloudflare:test")).listDurableObjectIds(env.RATELIMIT);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const dump = await runInDurableObject(env.RATELIMIT.get(id), async (_i, s) => JSON.stringify([...(await s.storage.list()).entries()]));
      expect(dump).not.toContain(ip);
    }
  });

  it("re-invite revokes the old token and closes its sockets", async () => {
    const { a, b, spaceId } = await pair();
    expect((await intent(a, { type: "REINVITE" })).json.view.pendingInvite).toBeTruthy();
    const va = await getView(a);
    const vb = await getView(b);
    expect(va.pendingInvite?.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(vb.pendingInvite).toBeNull(); // only the inviter sees it
    // old token still works until the code is used
    expect((await call("GET", "/api/space", { creds: b })).status).toBe(200);

    const { openSocket } = await import("./helpers");
    const sock = await openSocket(b);
    const j = await join(va.pendingInvite!.code, { displayName: "Ben2", tz: "Europe/London" });
    expect(j.status).toBe(201);
    expect(j.json.partner).toBe(1);
    expect(j.json.token).not.toBe(b.token);
    expect(await sock.closed).toBe(4001);
    expect((await call("GET", "/api/space", { creds: b })).status).toBe(401);
    const nb = { spaceId, token: j.json.token, partner: 1 as const };
    const after = await getView(nb);
    expect(after.partners[1].name).toBe("Ben2");
    expect(after.road.partners[1].tz).toBe("Europe/London");
    expect((await getView(a)).pendingInvite).toBeNull();
    // old and new hash: the old hash is gone from storage
    const dump = await dumpStorage(spaceId);
    expect(dump.text).not.toContain(await sha256Hex(b.token));
    // that code cannot be used twice
    expect((await join(va.pendingInvite!.code)).json.error).toBe("code_invalid");
  });
});
