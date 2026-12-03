import { describe, expect, it } from "vitest";
import { call, getView, intent, pair, resolvePending, webp } from "./helpers";

type Creds = Awaited<ReturnType<typeof pair>>["a"];
async function upload(c: Creds) {
  return (await call("POST", "/api/space/blob", { creds: c, raw: webp(120) })).json.blobId as string;
}

describe("Moment Hunter", () => {
  it("hides each photo until both have answered, then reveals both and counts the round", async () => {
    const { a, b } = await pair();
    const start = (await getView(a)).arcade.hunt;
    expect(start).toMatchObject({ round: 1, status: "your_turn", together: 0, mine: null, theirs: null });
    expect(start.promptId).not.toBe("");
    expect((await getView(b)).arcade.hunt.promptId).toBe(start.promptId); // same prompt for both

    const pa = await upload(a);
    expect((await intent(a, { type: "HUNT_ANSWER", blobId: pa })).status).toBe(200);
    expect((await intent(a, { type: "HUNT_ANSWER", blobId: await upload(a) })).status).toBe(400); // once per round
    expect((await getView(a)).arcade.hunt).toMatchObject({ status: "waiting", mine: pa, theirs: null });
    const vb = await getView(b);
    expect(vb.arcade.hunt).toMatchObject({ status: "your_turn", theyPlayed: true, theirs: null });
    expect(JSON.stringify(vb)).not.toContain(pa); // no peeking before answering

    const pb = await upload(b);
    expect((await intent(b, { type: "HUNT_ANSWER", blobId: pb })).status).toBe(200);
    const done = (await getView(a)).arcade.hunt;
    expect(done).toMatchObject({ status: "done", mine: pa, theirs: pb, together: 1 });
    expect(done.doneAt).not.toBeNull();
  });

  it("only takes a fresh photo the Partner uploaded themselves", async () => {
    const { a, b } = await pair();
    const theirs = await upload(b);
    expect((await intent(a, { type: "HUNT_ANSWER", blobId: theirs })).status).toBe(400);
    expect((await intent(a, { type: "HUNT_ANSWER", blobId: "0".repeat(32) })).status).toBe(400);
    const used = await upload(a);
    await intent(a, { type: "POST", kind: "photo", blobId: used });
    expect((await intent(a, { type: "HUNT_ANSWER", blobId: used })).status).toBe(400); // already a Postcard
  });

  it("next round needs a finished round, is idempotent, and deletes the old photos", async () => {
    const { a, b } = await pair();
    expect((await intent(a, { type: "ARCADE_NEXT", game: "hunt", round: 1 })).status).toBe(400); // not finished
    const pa = await upload(a);
    await intent(a, { type: "HUNT_ANSWER", blobId: pa });
    await intent(b, { type: "HUNT_ANSWER", blobId: await upload(b) });
    const first = (await getView(a)).arcade.hunt.promptId;
    expect((await intent(a, { type: "ARCADE_NEXT", game: "hunt", round: 1 })).status).toBe(200);
    expect((await intent(b, { type: "ARCADE_NEXT", game: "hunt", round: 1 })).status).toBe(200); // both tapped: still one round
    const v = (await getView(b)).arcade.hunt;
    expect(v).toMatchObject({ round: 2, status: "your_turn", together: 1, mine: null });
    expect(v.promptId).not.toBe(first);
    expect((await call("GET", `/api/space/blob/${pa}`, { creds: a })).status).toBe(404);
  });
});

describe("Couple's Trivia", () => {
  it("keeps picks hidden until both play, then scores each guess", async () => {
    const { a, b } = await pair();
    expect((await intent(a, { type: "TRIVIA_ANSWER", self: 4, guess: 0 })).status).toBe(400);
    expect((await intent(a, { type: "TRIVIA_ANSWER", self: 1, guess: 2 })).status).toBe(200);
    expect((await getView(b)).arcade.trivia).toMatchObject({ status: "your_turn", theyPlayed: true, theirs: null });
    expect((await intent(b, { type: "TRIVIA_ANSWER", self: 2, guess: 3 })).status).toBe(200);
    expect((await getView(a)).arcade.trivia).toMatchObject({
      status: "done",
      mine: { self: 1, guess: 2 },
      theirs: { self: 2, guess: 3 },
      iGotRight: 1, // A guessed 2, B said 2
      theyGotRight: 0, // B guessed 3, A said 1
      together: 1,
    });
  });
});

describe("Arcade bonus roll", () => {
  it("finishing an Arcade round together unlocks one bonus Roll a day", async () => {
    const { a, b } = await pair({ tone: "playful" });
    expect((await intent(a, { type: "ROLL" })).status).toBe(200);
    await resolvePending(a);
    expect((await getView(a)).canRoll).toBe("already_rolled_today");
    await intent(a, { type: "TRIVIA_ANSWER", self: 0, guess: 0 });
    await intent(b, { type: "TRIVIA_ANSWER", self: 0, guess: 0 });
    const v = await getView(a);
    expect(v.rolls).toMatchObject({ allowed: 2, bonuses: ["arcade"] });
    expect(v.canRoll).toBeNull();
    // a second game the same day adds nothing more
    await intent(a, { type: "HUNT_ANSWER", blobId: await upload(a) });
    await intent(b, { type: "HUNT_ANSWER", blobId: await upload(b) });
    expect((await getView(a)).rolls.allowed).toBe(2);
  });
});
