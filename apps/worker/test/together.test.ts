import { describe, expect, it } from "vitest";
import { getView, intent, pair } from "./helpers";

const SLOT = 30 * 60_000;
const H = 3_600_000;
const aligned = (t: number) => t - (t % SLOT);

describe("Our Week", () => {
  it("each Partner edits only their own lane; both see both lanes", async () => {
    const { a, b } = await pair();
    const t0 = aligned(Date.now()) + 2 * H;
    const r = await intent(a, { type: "SET_WEEK", from: t0, to: t0 + 4 * H, blocks: [{ start: t0, end: t0 + 2 * H, kind: "free" }] });
    expect(r.status).toBe(200);
    await intent(b, { type: "SET_WEEK", from: t0, to: t0 + 4 * H, blocks: [{ start: t0 + H, end: t0 + 3 * H, kind: "busy" }] });
    const v = await getView(b);
    expect(v.week[0]).toEqual([{ start: t0, end: t0 + 2 * H, kind: "free" }]);
    expect(v.week[1]).toEqual([{ start: t0 + H, end: t0 + 3 * H, kind: "busy" }]);
  });

  it("an edit replaces only its range", async () => {
    const { a } = await pair();
    const t0 = aligned(Date.now()) + 2 * H;
    await intent(a, { type: "SET_WEEK", from: t0, to: t0 + 8 * H, blocks: [{ start: t0, end: t0 + 8 * H, kind: "maybe" }] });
    await intent(a, { type: "SET_WEEK", from: t0 + 2 * H, to: t0 + 4 * H, blocks: [] });
    expect((await getView(a)).week[0]).toEqual([
      { start: t0, end: t0 + 2 * H, kind: "maybe" },
      { start: t0 + 4 * H, end: t0 + 8 * H, kind: "maybe" },
    ]);
  });

  it("rejects misaligned or out-of-window edits", async () => {
    const { a } = await pair();
    const t0 = aligned(Date.now()) + 2 * H;
    expect((await intent(a, { type: "SET_WEEK", from: t0 + 1, to: t0 + H, blocks: [] })).status).toBe(400);
    expect((await intent(a, { type: "SET_WEEK", from: t0 + 60 * 24 * H, to: t0 + 61 * 24 * H, blocks: [] })).status).toBe(400);
    expect((await intent(a, { type: "SET_WEEK", from: t0, to: t0 + H, blocks: [{ start: t0, end: t0 + H, kind: "partying" }] })).status).toBe(400);
  });
});

describe("Visit", () => {
  it("either Partner sets or clears the next visit", async () => {
    const { a, b } = await pair();
    const at = Date.now() + 20 * 24 * H;
    expect((await intent(b, { type: "SET_VISIT", at })).status).toBe(200);
    expect((await getView(a)).visit).toEqual({ at, setBy: 1 });
    await intent(a, { type: "SET_VISIT", at: null });
    expect((await getView(b)).visit).toBeNull();
    expect((await intent(a, { type: "SET_VISIT", at: Date.now() + 5 * 366 * 24 * H })).status).toBe(400);
  });
});

describe("Reactions", () => {
  it("only after both answered; each sees the other's reaction", async () => {
    const { a, b } = await pair({ tone: "playful" });
    expect((await getView(a)).daily.myReaction).toBeNull();
    const answer = { kind: "text", text: "toast" };
    await intent(a, { type: "DAILY_ANSWER", answer });
    expect((await intent(a, { type: "REACT", reaction: "heart" })).status).toBe(400);
    await intent(b, { type: "DAILY_ANSWER", answer });
    expect((await intent(a, { type: "REACT", reaction: "laugh" })).status).toBe(200);
    expect((await intent(a, { type: "REACT", reaction: "heart" })).status).toBe(200);
    expect((await intent(a, { type: "REACT", reaction: "wink" })).status).toBe(400);
    const vb = await getView(b);
    expect(vb.daily.theirReaction).toBe("heart");
    expect(vb.daily.myReaction).toBeNull();
  });
});
