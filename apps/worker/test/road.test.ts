import { describe, expect, it } from "vitest";
import { rollDie } from "../src/util";
import { advance, call, create, getView, intent, iid, pair, patchRoad, resolvePending } from "./helpers";

describe("road over the wire", () => {
  it("dice are server-side: a client-sent value is ignored", async () => {
    const { a } = await pair();
    const r = await call("POST", "/api/space/intent", { creds: a, body: { id: iid(), type: "ROLL", value: 99, roll: 6 } });
    expect(r.status).toBe(200);
    expect(r.json.roll).toBeGreaterThanOrEqual(1);
    expect(r.json.roll).toBeLessThanOrEqual(6);
    expect(r.json.view.road.partners[0].pos).toBe(r.json.roll);
  });

  it("the die is unbiased enough (rejection sampling)", () => {
    const counts = new Array(7).fill(0);
    for (let i = 0; i < 6000; i++) counts[rollDie()]++;
    expect(counts[0]).toBe(0);
    for (let f = 1; f <= 6; f++) expect(counts[f]).toBeGreaterThan(800);
  });

  it("one roll per day via HTTP, and a new Day allows another", async () => {
    const { a } = await pair();
    const first = await intent(a, { type: "ROLL" });
    expect(first.status).toBe(200);
    await resolvePending(a);
    const second = await intent(a, { type: "ROLL" });
    expect(second.status).toBe(400);
    expect(second.json).toEqual({ ok: false, error: "already_rolled_today" });
    expect((await getView(a)).canRoll).toBe("already_rolled_today");

    await advance(a.spaceId, 26 * 3600_000);
    expect((await getView(a)).canRoll).toBeNull();
    expect((await intent(a, { type: "ROLL" })).status).toBe(200);
  });

  it("an unresolved Tile blocks the next roll", async () => {
    const { a } = await pair();
    await patchRoad(a.spaceId, (r) => (r.partners[0].pending = { type: "tile", tileId: "x", kind: "milestone" }));
    expect((await intent(a, { type: "ROLL" })).json.error).toBe("pending_unresolved");
  });

  it("both Partners roll in the same instant: both apply and state is consistent", async () => {
    const { a, b } = await pair();
    const [ra, rb] = await Promise.all([intent(a, { type: "ROLL" }), intent(b, { type: "ROLL" })]);
    expect(ra.status).toBe(200);
    expect(rb.status).toBe(200);
    const v = await getView(a);
    expect(v.road.partners[0].pos).toBe(ra.json.roll);
    expect(v.road.partners[1].pos).toBe(rb.json.roll);
    expect(v.road.partners[0].lastRollAt).not.toBeNull();
    expect(v.road.partners[1].lastRollAt).not.toBeNull();
    const vb = await getView(b);
    expect(vb.road).toEqual(v.road);
  });

  it("replaying an intent id applies it once and returns the same roll", async () => {
    const { a } = await pair();
    const id = iid();
    const one = await call("POST", "/api/space/intent", { creds: a, body: { id, type: "ROLL" } });
    const two = await call("POST", "/api/space/intent", { creds: a, body: { id, type: "ROLL" } });
    expect(two.status).toBe(200);
    expect(two.json.roll).toBe(one.json.roll);
    expect(two.json.view.road.partners[0].pos).toBe(one.json.roll);
  });

  it("an HTTP-only Partner can play a whole Day", async () => {
    const { a } = await pair();
    expect((await intent(a, { type: "ROLL" })).status).toBe(200);
    await resolvePending(a);
    const v = await getView(a);
    expect(v.road.partners[0].pending).toBeNull();
    expect(v.canRoll).toBe("already_rolled_today");
  });

  it("rejects unknown intents, bad ids and bad options", async () => {
    const { a } = await pair();
    expect((await call("POST", "/api/space/intent", { creds: a, body: { id: iid(), type: "FLY" } })).json.error).toBe("bad_request");
    expect((await call("POST", "/api/space/intent", { creds: a, body: { type: "ROLL" } })).json.error).toBe("bad_request");
    expect((await call("POST", "/api/space/intent", { creds: a, raw: "not json" })).json.error).toBe("bad_request");
    expect((await intent(a, { type: "CHOOSE", option: 0 })).json.error).toBe("no_pending");
    expect((await intent(a, { type: "CHOOSE", option: "0" })).json.error).toBe("bad_request");
  });

  it("before the second Partner joins only SET_PROFILE works", async () => {
    const { made } = await create();
    const a = { spaceId: made.spaceId, token: made.token, partner: 0 as const };
    expect((await intent(a, { type: "ROLL" })).json).toEqual({ ok: false, error: "not_ready" });
    expect((await intent(a, { type: "DAILY_ANSWER", answer: { kind: "text", text: "hi" } })).json.error).toBe("not_ready");
    const p = await intent(a, { type: "SET_PROFILE", name: "Asha K", city: "Pune", lat: 18.5, lon: 73.8 });
    expect(p.status).toBe(200);
    expect(p.json.view.partners[0]).toMatchObject({ name: "Asha K", city: "Pune", lat: 18.5, lon: 73.8 });
    expect((await intent(a, { type: "SET_PROFILE", lat: 200 })).json.error).toBe("bad_request");
    expect((await intent(a, { type: "SET_PROFILE", tz: "Nope/Nope" })).json.error).toBe("bad_timezone");
  });

  it("thinking of you is limited to once per 10 minutes per Partner", async () => {
    const { a, b } = await pair();
    expect((await intent(a, { type: "THINKING_OF_YOU" })).status).toBe(200);
    const again = await intent(a, { type: "THINKING_OF_YOU" });
    expect(again.status).toBe(429);
    expect(again.json.error).toBe("rate_limited");
    expect((await intent(b, { type: "THINKING_OF_YOU" })).status).toBe(200); // per slot
    await advance(a.spaceId, 11 * 60_000);
    expect((await intent(a, { type: "THINKING_OF_YOU" })).status).toBe(200);
  });
});
