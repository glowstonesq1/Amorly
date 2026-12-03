import { runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { advance, call, dumpStorage, getView, iid, intent, pair, spaceStub, type Json } from "./helpers";

type Creds = Awaited<ReturnType<typeof pair>>["a"];
const PROMPT = "swap-small-win";
const active = async (c: Creds) => (await getView(c)).games.active as Json[];
const start = async (c: Creds, game: Json) => {
  const r = await intent(c, { type: "GAME_START", game });
  expect(r.status).toBe(200);
  return (r.json.view.games.active as Json[])[0];
};

describe("Arcade Games: turn ownership and hidden answers (server-enforced)", () => {
  it("Question Swap: hidden until both answer, then both see both; second answer by the same Partner refused", async () => {
    const { a, b } = await pair();
    const g = await start(a, { type: "question_swap", promptId: PROMPT, answer: "secret-from-a" });
    expect(g).toMatchObject({ type: "question_swap", turn: "them", startedBy: "me", mine: "secret-from-a" });

    const vb = await getView(b);
    expect(vb.games.active[0]).toMatchObject({ id: g.id, turn: "me", theirs: null, theyAnswered: true });
    expect(JSON.stringify(vb)).not.toContain("secret-from-a");

    const again = await intent(a, { type: "GAME_MOVE", game: g.id, move: { move: "answer", text: "twice" } });
    expect(again.status).toBe(409);
    expect(again.json.error).toBe("not_your_turn");

    expect((await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "answer", text: "from-b" } })).status).toBe(200);
    const done = (await getView(a)).games;
    expect(done.active).toHaveLength(0);
    expect(done.past[0]).toMatchObject({ id: g.id, status: "completed", mine: "secret-from-a", theirs: "from-b" });
  });

  it("Three-Clue: only the guesser guesses, only the clue giver judges", async () => {
    const { a, b } = await pair();
    const g = await start(a, { type: "three_clue", clues: ["round", "ticks", "wall"] });
    expect((await intent(a, { type: "GAME_MOVE", game: g.id, move: { move: "guess", text: "clock" } })).json.error).toBe("not_your_turn");
    expect((await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "guess", text: "clock" } })).status).toBe(200);
    expect((await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "judge", gotIt: true } })).json.error).toBe("not_your_turn");
    expect((await intent(a, { type: "GAME_MOVE", game: g.id, move: { move: "judge", gotIt: true, note: "kitchen" } })).status).toBe(200);
    expect((await getView(b)).games.past[0]).toMatchObject({ guess: "clock", gotIt: true, note: "kitchen" });
  });

  it("Story alternates; turns are persisted", async () => {
    const { a, b, spaceId } = await pair();
    const g = await start(b, { type: "story", sentence: "The parcel arrived open." });
    expect((await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "add", sentence: "again" } })).status).toBe(409);
    expect((await intent(a, { type: "GAME_MOVE", game: g.id, move: { move: "add", sentence: "Inside was one sock." } })).status).toBe(200);
    const s = (await active(b))[0];
    expect(s.sentences).toEqual([
      { by: "me", text: "The parcel arrived open." },
      { by: "them", text: "Inside was one sock." },
    ]);
    const dump = await dumpStorage(spaceId);
    expect(dump.text).toContain("Inside was one sock.");
    expect(dump.text).toMatch(/"game":"[0-9a-f]{16}","n":2,"author":0/);
  });

  it("validates payloads with Zod: lengths, cleaned text, unknown prompts, unknown fields", async () => {
    const { a } = await pair();
    const bad: Json[] = [
      { type: "question_swap", promptId: "not-in-pack" },
      { type: "question_swap", promptId: "../etc" },
      { type: "three_clue", clues: ["a", "b"] },
      { type: "three_clue", clues: ["a", "b", " \u0000 "] }, // empty after cleaning
      { type: "story", sentence: "x".repeat(201) },
      { type: "envelope", prediction: "x", targetDate: "tomorrow" },
      { type: "hangman" },
    ];
    for (const game of bad) expect((await intent(a, { type: "GAME_START", game })).status, JSON.stringify(game)).toBe(400);
    const g = await start(a, { type: "story", sentence: "  Hi\u0007 there  " });
    expect(g.sentences[0].text).toBe("Hi there");
  });

  it("put away: only the starter, only before the other played", async () => {
    const { a, b } = await pair();
    const g = await start(a, { type: "story", sentence: "Once" });
    expect((await intent(b, { type: "GAME_PUT_AWAY", game: g.id })).status).toBe(400);
    expect((await intent(a, { type: "GAME_PUT_AWAY", game: g.id })).status).toBe(200);
    const v = (await getView(a)).games;
    expect(v.active).toHaveLength(0);
    expect(v.past).toHaveLength(0); // put-away Games are not shown as past
  });

  it("caps active Games at 12", async () => {
    const { a } = await pair();
    for (let i = 0; i < 12; i++) await start(a, { type: "story", sentence: `s${i}` });
    expect((await intent(a, { type: "GAME_START", game: { type: "story", sentence: "13th" } })).status).toBe(400);
  });

  it("a Game waits days without changing, then finishes", async () => {
    const { a, b, spaceId } = await pair();
    const g = await start(a, { type: "three_clue", clues: ["a", "b", "c"] });
    await advance(spaceId, 3 * 86_400_000);
    expect((await active(b))[0]).toMatchObject({ id: g.id, status: "active", turn: "me" });
    expect((await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "guess", text: "late" } })).status).toBe(200);
  });

  it("finishing a Game together earns the arcade bonus roll", async () => {
    const { a, b } = await pair();
    expect((await getView(a)).rolls.bonuses).not.toContain("arcade");
    const g = await start(a, { type: "question_swap", promptId: PROMPT, answer: "x" });
    await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "answer", text: "y" } });
    expect((await getView(a)).rolls.bonuses).toContain("arcade");
  });

  it("replaying the same intent id applies it once", async () => {
    const { a } = await pair();
    const body = { id: iid(), type: "GAME_START", game: { type: "story", sentence: "once" } };
    await call("POST", "/api/space/intent", { creds: a, body });
    await call("POST", "/api/space/intent", { creds: a, body });
    expect(await active(a)).toHaveLength(1);
  });
});

describe("Prediction Envelope: reveal time in the receiver's timezone", () => {
  // a = Asia/Kolkata (writer), b = America/New_York (receiver)
  it("snapshots the receiver's tz, keeps the text from them until 08:00 their time, and wakes them then", async () => {
    const { a, b, spaceId } = await pair();
    const now = (await getView(a)).createdAt; // close enough to "now" on the test clock
    const tomorrowNY = new Date(now - 5 * 3600e3 + 86_400_000).toISOString().slice(0, 10);
    const g = await start(a, { type: "envelope", prediction: "you will sing in the shower", targetDate: tomorrowNY });
    expect(g.receiverTz).toBe("America/New_York");
    const expected = Date.parse(`${tomorrowNY}T08:00:00-05:00`); // December: EST
    expect(g.revealAt).toBe(expected);

    // b moves to Tokyo: the reveal does not move.
    await intent(b, { type: "SET_PROFILE", tz: "Asia/Tokyo" });
    const sealed = (await active(b))[0];
    expect(sealed).toMatchObject({ sealed: true, prediction: null, revealAt: expected, receiverTz: "America/New_York" });
    expect(JSON.stringify(await getView(b))).not.toContain("sing in the shower");
    expect((await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "came_true", value: true } })).status).toBe(400);

    // The alarm is armed for the opening; past it, the receiver can read and judge.
    const dump = await dumpStorage(spaceId);
    expect(dump.text).toContain(`"wake_at":${expected}`);
    await advance(spaceId, expected - now + 1000);
    expect(await runDurableObjectAlarm(spaceStub(spaceId))).toBe(true);
    expect((await dumpStorage(spaceId)).text).not.toContain(`"wake_at":${expected}`);
    expect((await active(b))[0]).toMatchObject({ sealed: false, prediction: "you will sing in the shower" });
    expect((await intent(b, { type: "GAME_MOVE", game: g.id, move: { move: "came_true", value: true } })).status).toBe(200);
  });

  it("rejects a date that is today or earlier for the receiver", async () => {
    const { a } = await pair();
    const now = (await getView(a)).createdAt;
    const todayNY = new Date(now - 5 * 3600e3).toISOString().slice(0, 10);
    expect((await intent(a, { type: "GAME_START", game: { type: "envelope", prediction: "x", targetDate: todayNY } })).status).toBe(400);
  });
});

describe("Arcade Games: Space isolation", () => {
  it("a Partner in Space X cannot read, move or put away a Game in Space Y", async () => {
    const x = await pair();
    const y = await pair();
    const g = await start(y.a, { type: "question_swap", promptId: PROMPT, answer: "y-only-secret" });
    expect(JSON.stringify(await getView(x.a))).not.toContain("y-only-secret");
    for (const body of [
      { type: "GAME_MOVE", game: g.id, move: { move: "answer", text: "intruder" } },
      { type: "GAME_PUT_AWAY", game: g.id },
    ]) {
      expect((await intent(x.b, body)).status).toBe(400); // unknown in X's Space
    }
    // A token for X with Y's spaceId is refused outright.
    const forged = { spaceId: y.spaceId, token: x.a.token };
    expect((await call("POST", "/api/space/intent", { creds: forged, body: { id: iid(), type: "GAME_MOVE", game: g.id, move: { move: "answer", text: "x" } } })).status).toBe(401);
    expect((await active(y.b))[0]).toMatchObject({ theyAnswered: true, mine: null });
  });
});
