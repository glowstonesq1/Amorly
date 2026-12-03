import { describe, expect, it } from "vitest";
import { addDays, calendarDate, instantAt } from "./day";
import { envelopeRange, gameView, moveGame, putAwayGame, startGame, turnOf, type Game, type GameResult } from "./games";

const NOW = Date.UTC(2026, 11, 4, 20, 0); // 2026-12-04 20:00 UTC
const ctx = (over: Partial<Parameters<typeof startGame>[2]> = {}) => ({
  id: "g1",
  now: NOW,
  receiverTz: "Asia/Tokyo",
  isPrompt: (id: string) => id === "p1",
  ...over,
});
const ok = (r: GameResult): Game => {
  if (!r.ok) throw new Error(r.error);
  return r.game;
};

describe("calendar helpers", () => {
  it("instantAt is the wall-clock time in the zone, across DST", () => {
    expect(new Date(instantAt("2026-12-06", 8, "Asia/Tokyo")).toISOString()).toBe("2026-12-05T23:00:00.000Z");
    // London: GMT in winter, BST in summer
    expect(new Date(instantAt("2026-01-10", 8, "Europe/London")).toISOString()).toBe("2026-01-10T08:00:00.000Z");
    expect(new Date(instantAt("2026-07-10", 8, "Europe/London")).toISOString()).toBe("2026-07-10T07:00:00.000Z");
    // The days of both 2026 US transitions
    expect(new Date(instantAt("2026-03-08", 8, "America/New_York")).toISOString()).toBe("2026-03-08T12:00:00.000Z");
    expect(new Date(instantAt("2026-11-01", 8, "America/New_York")).toISOString()).toBe("2026-11-01T13:00:00.000Z");
    // Half-hour zone
    expect(new Date(instantAt("2026-12-06", 8, "Asia/Kolkata")).toISOString()).toBe("2026-12-06T02:30:00.000Z");
  });

  it("a wall time inside a spring-forward gap moves to the next real hour", () => {
    const t = instantAt("2026-03-08", 2, "America/New_York"); // 02:00 does not exist that night
    expect(new Date(t).toISOString()).toBe("2026-03-08T07:00:00.000Z"); // 03:00 EDT
  });

  it("calendarDate and addDays", () => {
    expect(calendarDate(NOW, "Asia/Tokyo")).toBe("2026-12-05");
    expect(calendarDate(NOW, "America/Los_Angeles")).toBe("2026-12-04");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("Question Swap", () => {
  it("hides their answer until I've answered, then shows both", () => {
    let g = ok(startGame({ type: "question_swap", promptId: "p1", answer: "secret-a" }, 0, ctx()));
    expect(turnOf(g)).toBe(1);
    expect(gameView(g, 1, NOW)).toMatchObject({ theirs: null, theyAnswered: true, turn: "me" });
    expect(JSON.stringify(gameView(g, 1, NOW))).not.toContain("secret-a");
    expect(moveGame(g, 0, { move: "answer", text: "again" }, NOW)).toEqual({ ok: false, error: "not_your_turn" });
    g = ok(moveGame(g, 1, { move: "answer", text: "yours" }, NOW + 1));
    expect(g.status).toBe("completed");
    expect(gameView(g, 0, NOW)).toMatchObject({ mine: "secret-a", theirs: "yours", turn: null });
  });

  it("either Partner can answer first when the starter didn't", () => {
    const g = ok(startGame({ type: "question_swap", promptId: "p1" }, 0, ctx()));
    expect(turnOf(g)).toBe("either");
    const g2 = ok(moveGame(g, 1, { move: "answer", text: "b first" }, NOW));
    expect(turnOf(g2)).toBe(0);
    expect(g2.answered).toBe(true);
  });

  it("rejects prompts that aren't in the pack", () => {
    expect(startGame({ type: "question_swap", promptId: "nope" }, 0, ctx()).ok).toBe(false);
  });
});

describe("Three-Clue Object", () => {
  it("clues → their guess → my judgement", () => {
    let g = ok(startGame({ type: "three_clue", clues: ["round", "ticks", "on the wall"] }, 0, ctx()));
    expect(moveGame(g, 0, { move: "guess", text: "clock" }, NOW)).toMatchObject({ error: "not_your_turn" });
    expect(moveGame(g, 1, { move: "judge", gotIt: true }, NOW)).toMatchObject({ error: "bad_request" });
    g = ok(moveGame(g, 1, { move: "guess", text: "clock" }, NOW));
    expect(turnOf(g)).toBe(0);
    expect(moveGame(g, 1, { move: "judge", gotIt: true }, NOW)).toMatchObject({ error: "not_your_turn" });
    g = ok(moveGame(g, 0, { move: "judge", gotIt: true, note: "the kitchen one" }, NOW));
    expect(g.status).toBe("completed");
    expect(gameView(g, 1, NOW)).toMatchObject({ guess: "clock", gotIt: true, note: "the kitchen one" });
  });
});

describe("One-Sentence Story", () => {
  it("alternates and completes at twelve sentences", () => {
    let g = ok(startGame({ type: "story", sentence: "s0" }, 1, ctx()));
    for (let i = 1; i < 12; i++) {
      const who = i % 2 === 1 ? 0 : 1;
      expect(moveGame(g, who === 0 ? 1 : 0, { move: "add", sentence: "x" }, NOW).ok).toBe(false); // not their turn
      g = ok(moveGame(g, who, { move: "add", sentence: `s${i}` }, NOW));
    }
    expect(g.status).toBe("completed");
    const v = gameView(g, 1, NOW);
    expect(v.type === "story" && v.sentences.map((s) => s.by).slice(0, 3)).toEqual(["me", "them", "me"]);
    expect(moveGame(g, 0, { move: "add", sentence: "13" }, NOW).ok).toBe(false);
  });
});

describe("Prediction Envelope", () => {
  // A in London writes at 2026-12-04 20:00 UTC (05:00 on the 5th in Tokyo). B is in Tokyo.
  it("defaults to tomorrow in the receiver's calendar", () => {
    expect(envelopeRange(NOW, "Asia/Tokyo").min).toBe("2026-12-06");
    expect(envelopeRange(NOW, "Europe/London").min).toBe("2026-12-05");
  });

  it("opens at 08:00 receiver time; sealed to the receiver until then, never to the writer", () => {
    const g = ok(startGame({ type: "envelope", prediction: "you'll laugh at the snow", targetDate: "2026-12-06" }, 0, ctx()));
    if (g.state.type !== "envelope") throw new Error();
    expect(new Date(g.state.revealAt).toISOString()).toBe("2026-12-05T23:00:00.000Z");
    expect(g.state.receiverTzSnapshot).toBe("Asia/Tokyo");
    const before = g.state.revealAt - 1;
    expect(gameView(g, 1, before)).toMatchObject({ prediction: null, sealed: true, turn: "me" });
    expect(JSON.stringify(gameView(g, 1, before))).not.toContain("snow");
    expect(gameView(g, 0, before)).toMatchObject({ prediction: "you'll laugh at the snow", sealed: true, turn: "them" });
    expect(moveGame(g, 1, { move: "came_true", value: true }, before)).toMatchObject({ error: "bad_request" });
    expect(gameView(g, 1, g.state.revealAt)).toMatchObject({ prediction: "you'll laugh at the snow", sealed: false });
    const done = ok(moveGame(g, 1, { move: "came_true", value: true }, g.state.revealAt));
    expect(done.status).toBe("completed");
  });

  it("rejects today, the past and more than a year out, in the receiver's calendar", () => {
    for (const d of ["2026-12-05", "2026-12-01", "2027-12-07", "2026-13-01", "2027-02-30", "soon"]) {
      expect(startGame({ type: "envelope", prediction: "x", targetDate: d }, 0, ctx()).ok).toBe(false);
    }
  });

  it("only the receiver judges it", () => {
    const g = ok(startGame({ type: "envelope", prediction: "x", targetDate: "2026-12-06" }, 0, ctx()));
    expect(moveGame(g, 0, { move: "came_true", value: true }, NOW + 9e9)).toMatchObject({ error: "not_your_turn" });
  });
});

describe("Put away", () => {
  it("only the starter, only before the other has played, and finished Games stay finished", () => {
    const g = ok(startGame({ type: "story", sentence: "once" }, 0, ctx()));
    expect(putAwayGame(g, 1, NOW).ok).toBe(false);
    expect(ok(putAwayGame(g, 0, NOW)).status).toBe("abandoned");
    const played = ok(moveGame(g, 1, { move: "add", sentence: "then" }, NOW));
    expect(putAwayGame(played, 0, NOW).ok).toBe(false);
    const abandoned = ok(putAwayGame(g, 0, NOW));
    expect(moveGame(abandoned, 1, { move: "add", sentence: "x" }, NOW).ok).toBe(false);
    expect(turnOf(abandoned)).toBeNull();
  });

  it("an Envelope can't be put away once it has opened", () => {
    const g = ok(startGame({ type: "envelope", prediction: "x", targetDate: "2026-12-06" }, 0, ctx()));
    if (g.state.type !== "envelope") throw new Error();
    expect(gameView(g, 0, g.state.revealAt - 1).canPutAway).toBe(true);
    expect(putAwayGame(g, 0, g.state.revealAt - 1).ok).toBe(true);
    expect(gameView(g, 0, g.state.revealAt).canPutAway).toBe(false);
    expect(putAwayGame(g, 0, g.state.revealAt).ok).toBe(false);
  });

  it("nothing expires: a Game waiting three days is untouched", () => {
    const g = ok(startGame({ type: "three_clue", clues: ["a", "b", "c"] }, 0, ctx()));
    const later = NOW + 3 * 86_400_000;
    expect(gameView(g, 1, later)).toMatchObject({ status: "active", turn: "me" });
    expect(moveGame(g, 1, { move: "guess", text: "late" }, later).ok).toBe(true);
  });
});
