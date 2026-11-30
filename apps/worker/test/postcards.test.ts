import { runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { advance, call, getView, intent, pair, resolvePending, spaceStub, webp } from "./helpers";

async function upload(c: Awaited<ReturnType<typeof pair>>["a"]) {
  return (await call("POST", "/api/space/blob", { creds: c, raw: webp(120) })).json.blobId as string;
}

describe("Postcards", () => {
  it("a question gets a reply and a reaction, both ways", async () => {
    const { a, b } = await pair();
    expect((await intent(a, { type: "POST", kind: "question", text: "What are you wearing to the wedding?" })).status).toBe(200);
    const card = (await getView(b)).postcards[0]!;
    expect(card).toMatchObject({ kind: "question", from: 0, text: "What are you wearing to the wedding?", replies: [] });
    expect((await intent(b, { type: "REPLY", postcard: card.id, text: "The green one" })).status).toBe(200);
    expect((await intent(a, { type: "REPLY", postcard: card.id, text: "Good choice" })).status).toBe(200);
    expect((await intent(b, { type: "REACT_POST", postcard: card.id, reaction: "heart" })).status).toBe(200);
    expect((await intent(a, { type: "REACT_POST", postcard: card.id, reaction: "heart" })).status).toBe(400); // not on your own
    const v = await getView(a);
    expect(v.postcards[0]!.replies.map((r) => r.text)).toEqual(["The green one", "Good choice"]);
    expect(v.postcards[0]!.reactions).toEqual({ 1: "heart" });
  });

  it("rejects empty, oversized or mismatched postcards", async () => {
    const { a } = await pair();
    expect((await intent(a, { type: "POST", kind: "note", text: "  " })).status).toBe(400);
    expect((await intent(a, { type: "POST", kind: "note", text: "x".repeat(281) })).status).toBe(400);
    expect((await intent(a, { type: "POST", kind: "photo", text: "no photo" })).status).toBe(400);
    expect((await intent(a, { type: "POST", kind: "letter", text: "hi" })).status).toBe(400);
  });

  it("a photo is sealed until opened, hides its id until then, and fades 5 minutes after", async () => {
    const { a, b } = await pair();
    const blobId = await upload(a);
    expect((await intent(a, { type: "POST", kind: "photo", blobId, text: "sunset" })).status).toBe(200);
    expect((await intent(a, { type: "POST", kind: "photo", blobId })).status).toBe(400); // one photo, one postcard
    const sealed = (await getView(b)).postcards[0]!;
    expect(sealed.photo).toEqual({ state: "sealed" });
    expect(JSON.stringify(await getView(b))).not.toContain(blobId);
    expect((await getView(a)).postcards[0]!.photo).toEqual({ state: "sent" });

    expect((await intent(a, { type: "OPEN_PHOTO", item: sealed.id })).status).toBe(400); // sender cannot open their own
    const opened = (await intent(b, { type: "OPEN_PHOTO", item: sealed.id })).json.view.postcards[0];
    expect(opened.photo.state).toBe("open");
    expect((await call("GET", `/api/space/blob/${opened.photo.blobId}`, { creds: b })).status).toBe(200);
    expect((await getView(a)).postcards[0]!.photo).toEqual({ state: "sent" }); // no read receipt

    await advance(a.spaceId, 5 * 60_000 + 1000);
    await runDurableObjectAlarm(spaceStub(a.spaceId));
    expect((await getView(b)).postcards[0]!.photo).toEqual({ state: "gone" });
    expect((await call("GET", `/api/space/blob/${blobId}`, { creds: b })).status).toBe(404);
    expect((await getView(b)).postcards[0]!.text).toBe("sunset"); // the words stay
  });

  it("an unopened photo expires after 10 days", async () => {
    const { a, b } = await pair();
    const blobId = await upload(b);
    await intent(b, { type: "POST", kind: "photo", blobId });
    await advance(a.spaceId, 10 * 86_400_000 + 1000);
    await runDurableObjectAlarm(spaceStub(a.spaceId));
    expect((await getView(a)).postcards[0]!.photo).toEqual({ state: "gone" });
    expect((await call("GET", `/api/space/blob/${blobId}`, { creds: b })).status).toBe(404);
  });

  it("a photo in a postcard survives the unreferenced-blob cleanup", async () => {
    const { a, b } = await pair();
    const blobId = await upload(a);
    await intent(a, { type: "POST", kind: "photo", blobId });
    await advance(a.spaceId, 2 * 3600_000);
    await runDurableObjectAlarm(spaceStub(a.spaceId));
    const v = await getView(b);
    expect(v.postcards[0]!.photo).toEqual({ state: "sealed" });
  });
});

describe("bonus rolls", () => {
  it("both answering the Daily Moment unlocks a second Roll; replying to a postcard a third", async () => {
    const { a, b } = await pair({ tone: "playful" });
    expect((await intent(a, { type: "ROLL" })).status).toBe(200);
    await resolvePending(a);
    expect((await getView(a)).canRoll).toBe("already_rolled_today");

    const answer = { kind: "text", text: "toast" };
    await intent(a, { type: "DAILY_ANSWER", answer });
    await intent(b, { type: "DAILY_ANSWER", answer });
    const v = await getView(a);
    expect(v.rolls).toMatchObject({ used: 1, allowed: 2, bonuses: ["daily"] });
    expect(v.canRoll).toBeNull();
    expect((await intent(a, { type: "ROLL" })).status).toBe(200);
    await resolvePending(a);
    expect((await getView(a)).canRoll).toBe("already_rolled_today");

    await intent(b, { type: "POST", kind: "question", text: "Tea or coffee today?" });
    const card = (await getView(a)).postcards[0]!;
    await intent(a, { type: "REPLY", postcard: card.id, text: "Tea" });
    expect((await getView(a)).rolls).toMatchObject({ allowed: 3, bonuses: ["daily", "postcard"] });
    expect((await intent(a, { type: "ROLL" })).status).toBe(200);
  });
});
