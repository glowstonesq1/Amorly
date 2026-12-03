import { describe, expect, it } from "vitest";
import { apply, canRoll, createRoad, MAX_ROLLS_PER_DAY, type Action, type RoadState } from "../src";
import { content } from "./fixture";

const DAY = 24 * 3600_000;
const T0 = Date.parse("2026-06-01T12:00:00Z");

function road(overrides: Partial<Parameters<typeof createRoad>[0]> = {}) {
  return createRoad({
    pack: "fixture@1",
    seed: 42,
    relationship: "couple",
    tone: "sweet",
    companionKind: "cat",
    timezones: ["Asia/Kolkata", "America/New_York"],
    ...overrides,
  });
}

function ok(state: RoadState, action: Action) {
  const r = apply(state, action, content);
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r;
}

/** Resolve whatever is pending for a Partner with the first option. */
function resolve(state: RoadState, partner: 0 | 1, now: number): RoadState {
  const p = state.partners[partner].pending;
  if (!p) return state;
  if (p.type === "tile" && p.kind === "choice") return ok(state, { type: "CHOOSE", partner, option: 0, now }).state;
  if (p.type === "companion" && p.stage === 0) return ok(state, { type: "NAME_COMPANION", partner, nameRef: "blob:1", now }).state;
  return ok(state, { type: "CONTINUE", partner, now }).state;
}

describe("createRoad", () => {
  it("lays out a 60-position Road with milestones at start, quarters and finish", () => {
    const s = road();
    expect(s.layout).toHaveLength(60);
    for (const i of [0, 15, 30, 44, 59]) expect(s.layout[i]).toBe("milestone");
    expect(s.layout.slice(0, 8)).not.toContain("companion");
  });

  it("is deterministic for a seed", () => {
    expect(road().layout).toEqual(road().layout);
    expect(road({ seed: 7 }).layout).not.toEqual(road().layout);
  });
});

describe("rolling", () => {
  it("allows one Roll per Partner per Day", () => {
    let s = ok(road(), { type: "ROLL", partner: 0, value: 2, now: T0 }).state;
    s = resolve(s, 0, T0);
    expect(apply(s, { type: "ROLL", partner: 0, value: 3, now: T0 + 3600_000 }, content)).toEqual({
      ok: false,
      error: "already_rolled_today",
    });
    expect(canRoll(s, 0, T0 + DAY)).toBeNull();
    // The other Partner has their own Day.
    expect(canRoll(s, 1, T0)).toBeNull();
  });

  it("blocks a Roll while the Partner's Tile is unresolved", () => {
    const s = ok(road(), { type: "ROLL", partner: 0, value: 1, now: T0 }).state;
    expect(s.partners[0].pending).not.toBeNull();
    expect(canRoll(s, 0, T0 + DAY)).toBe("pending_unresolved");
  });

  it("rejects die values outside 1..6", () => {
    for (const value of [0, 7, 2.5, Number.NaN]) {
      expect(apply(road(), { type: "ROLL", partner: 0, value, now: T0 }, content)).toEqual({ ok: false, error: "bad_value" });
    }
  });

  it("does not mutate the input state", () => {
    const s = road();
    const before = JSON.parse(JSON.stringify(s));
    ok(s, { type: "ROLL", partner: 0, value: 4, now: T0 });
    expect(s).toEqual(before);
  });
});

describe("choices", () => {
  it("applies Bond and Flags from the chosen option and writes a Story Entry", () => {
    let s = road();
    s = { ...s, partners: [{ ...s.partners[0], pending: { type: "tile", tileId: "trip", kind: "choice" } }, s.partners[1]] };
    const r = ok(s, { type: "CHOOSE", partner: 0, option: 0, now: T0 });
    expect(r.state.bond).toBe(56);
    expect(r.state.flags).toContain("roadtrip");
    expect(r.entries).toEqual([{ kind: "tile", tileId: "trip", option: 0, partner: 0, at: T0, bondDelta: 6, seq: 0 }]);
  });

  it("rejects an option that does not exist and acting for the wrong Partner", () => {
    let s = road();
    s = { ...s, partners: [{ ...s.partners[0], pending: { type: "tile", tileId: "c1", kind: "choice" } }, s.partners[1]] };
    expect(apply(s, { type: "CHOOSE", partner: 0, option: 2, now: T0 }, content)).toEqual({ ok: false, error: "bad_option" });
    expect(apply(s, { type: "CHOOSE", partner: 1, option: 0, now: T0 }, content)).toEqual({ ok: false, error: "no_pending" });
  });

  it("only draws Tiles whose Flag requirements are met, in the Space's tone and relationship", () => {
    // Play many seeds; 'after-trip' must never appear before 'roadtrip' is set,
    // 'spicy' never in a sweet Space, 'friends-only' never in a couple Space.
    for (let seed = 0; seed < 200; seed++) {
      let s = road({ seed });
      for (let day = 0; day < 40 && !s.ending; day++) {
        for (const partner of [0, 1] as const) {
          if (canRoll(s, partner, T0 + day * DAY)) continue;
          const flagsBefore = [...s.flags];
          s = ok(s, { type: "ROLL", partner, value: 1 + ((seed + day) % 6), now: T0 + day * DAY }).state;
          const p = s.partners[partner].pending;
          if (p?.type === "tile") {
            expect(p.tileId).not.toBe("spicy");
            expect(p.tileId).not.toBe("friends-only");
            if (p.tileId === "after-trip") expect(flagsBefore).toContain("roadtrip");
          }
          s = resolve(s, partner, T0 + day * DAY);
        }
      }
    }
  });
});

describe("companion", () => {
  it("arrives the first time both Partners land on the same position, then grows", () => {
    let s = ok(road(), { type: "ROLL", partner: 0, value: 3, now: T0 }).state;
    s = resolve(s, 0, T0);
    s = ok(s, { type: "ROLL", partner: 1, value: 3, now: T0 }).state;
    expect(s.companion).toEqual({ stage: 0, nameRef: null });
    expect(s.flags).toContain("companion.arrived");
    expect(s.partners[1].pending).toEqual({ type: "companion", stage: 0 });
    expect(apply(s, { type: "CONTINUE", partner: 1, now: T0 }, content)).toEqual({ ok: false, error: "wrong_action_for_pending" });

    const named = ok(s, { type: "NAME_COMPANION", partner: 1, nameRef: "blob:abc", now: T0 });
    expect(named.state.companion).toEqual({ stage: 0, nameRef: "blob:abc" });
    expect(named.entries[0]).toMatchObject({ kind: "companion", stage: 0, bondDelta: 3, partner: null });

    // Meet again a Day later: stage 1 beat.
    s = named.state;
    s = ok(s, { type: "ROLL", partner: 0, value: 2, now: T0 + DAY }).state;
    s = resolve(s, 0, T0 + DAY);
    s = ok(s, { type: "ROLL", partner: 1, value: 2, now: T0 + DAY }).state;
    expect(s.partners[1].pending).toEqual({ type: "companion", stage: 1 });
  });

  it("does not trigger at the start position or the finish", () => {
    const s = road();
    expect(s.partners[0].pos).toBe(s.partners[1].pos);
    expect(s.companion).toBeNull();
    let f = { ...s, partners: [{ ...s.partners[0], pos: 57 }, { ...s.partners[1], pos: 59, finished: true }] as RoadState["partners"] };
    f = ok(f, { type: "ROLL", partner: 0, value: 6, now: T0 }).state;
    expect(f.companion).toBeNull();
    expect(f.ending).not.toBeNull();
  });
});

describe("endings", () => {
  it("picks an Ending only when both Partners finish", () => {
    let s = road();
    s = { ...s, partners: [{ ...s.partners[0], pos: 58 }, { ...s.partners[1], pos: 55 }] };
    s = ok(s, { type: "ROLL", partner: 0, value: 6, now: T0 }).state;
    expect(s.partners[0].finished).toBe(true);
    expect(s.ending).toBeNull();
    expect(canRoll(s, 0, T0 + DAY)).toBe("finished");
    const r = ok(s, { type: "ROLL", partner: 1, value: 6, now: T0 });
    expect(r.state.ending).toBe("steady");
    expect(r.entries.map((e) => e.kind)).toEqual(["finish", "ending"]);
    expect(canRoll(r.state, 1, T0 + DAY)).toBe("season_over");
  });

  it("chooses by Flags and Bond", () => {
    const base = road();
    const finish = (flags: string[], bond: number) => {
      const s: RoadState = { ...base, flags, bond, partners: [{ ...base.partners[0], pos: 59, finished: true }, { ...base.partners[1], pos: 58 }] };
      return ok(s, { type: "ROLL", partner: 1, value: 1, now: T0 }).state.ending;
    };
    expect(finish(["roadtrip"], 70)).toBe("adventurers");
    expect(finish(["roadtrip"], 55)).toBe("steady");
    expect(finish([], 20)).toBe("still-learning");
  });
});

describe("review regressions", () => {
  it("cannot gain Rolls by switching timezone back and forth", () => {
    let s = road({ timezones: ["Pacific/Kiritimati", "UTC"] });
    let rolls = 0;
    for (let i = 0; i < 6; i++) {
      for (const tz of ["Pacific/Kiritimati", "Etc/GMT+12"]) {
        s = ok(s, { type: "SET_TIMEZONE", partner: 0, tz }).state;
        const r = apply(s, { type: "ROLL", partner: 0, value: 1, now: T0 + i }, content);
        if (r.ok) {
          rolls++;
          s = resolve(r.state, 0, T0);
        }
      }
    }
    expect(rolls).toBe(1);
  });

  it("returns errors instead of throwing on bad partner, time or content", () => {
    const s = road();
    expect(apply(s, { type: "ROLL", partner: 2 as 0, value: 1, now: T0 }, content)).toEqual({ ok: false, error: "bad_partner" });
    expect(apply(s, { type: "ROLL", partner: 0, value: 1, now: Number.NaN }, content)).toEqual({ ok: false, error: "bad_time" });
    const f: RoadState = { ...s, partners: [{ ...s.partners[0], pos: 59, finished: true }, { ...s.partners[1], pos: 58 }] };
    expect(apply(f, { type: "ROLL", partner: 1, value: 1, now: T0 }, { ...content, endings: [] })).toEqual({ ok: false, error: "bad_content" });
  });

  it("lets a Partner skip a pending choice whose Tile vanished from the pack", () => {
    let s = road();
    s = { ...s, partners: [{ ...s.partners[0], pending: { type: "tile", tileId: "gone", kind: "choice" } }, s.partners[1]] };
    expect(apply(s, { type: "CHOOSE", partner: 0, option: 0, now: T0 }, content)).toEqual({ ok: false, error: "bad_content" });
    const r = ok(s, { type: "CONTINUE", partner: 0, now: T0 });
    expect(r.state.partners[0].pending).toBeNull();
  });

  it("lets either Partner name the Companion, and never asks again", () => {
    let s = ok(road(), { type: "ROLL", partner: 0, value: 3, now: T0 }).state;
    s = resolve(s, 0, T0);
    s = ok(s, { type: "ROLL", partner: 1, value: 3, now: T0 }).state;
    // Partner 0 was already standing there and names it; Partner 1's prompt is cleared.
    s = ok(s, { type: "NAME_COMPANION", partner: 0, nameRef: "blob:a", now: T0 }).state;
    expect(s.partners[1].pending).toBeNull();
    expect(apply(s, { type: "NAME_COMPANION", partner: 1, nameRef: "blob:b", now: T0 }, content)).toEqual({ ok: false, error: "wrong_action_for_pending" });
    // With content offering no later stages, a second meeting is stage 1, not a rename.
    const thin = { ...content, companionStages: 0 };
    s = (apply(s, { type: "ROLL", partner: 0, value: 2, now: T0 + DAY }, thin) as { state: RoadState }).state;
    s = resolve(s, 0, T0 + DAY);
    s = (apply(s, { type: "ROLL", partner: 1, value: 2, now: T0 + DAY }, thin) as { state: RoadState }).state;
    expect(s.partners[1].pending).toEqual({ type: "companion", stage: 1 });
  });

  it("does not grow `used` with duplicates", () => {
    let s = road({ seed: 3 });
    for (let day = 0; day < 40 && !s.ending; day++) {
      for (const partner of [0, 1] as const) {
        if (canRoll(s, partner, T0 + day * DAY)) continue;
        s = ok(s, { type: "ROLL", partner, value: 1, now: T0 + day * DAY }).state;
        s = resolve(s, partner, T0 + day * DAY);
      }
    }
    expect(new Set(s.used).size).toBe(s.used.length);
  });
});

describe("bonus rolls", () => {
  it("allowance 2 lets a Partner roll twice in a Day, capped at MAX_ROLLS_PER_DAY, reset next Day", () => {
    let s = road();
    const roll = (allowance: number) => {
      const r = apply(s, { type: "ROLL", partner: 0, value: 1, now: T0, allowance }, content);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
      s.partners[0].pending = null;
    };
    roll(2);
    expect(canRoll(s, 0, T0, 1)).toBe("already_rolled_today");
    expect(canRoll(s, 0, T0, 2)).toBeNull();
    roll(2);
    expect(canRoll(s, 0, T0, 2)).toBe("already_rolled_today");
    for (let i = 2; i < MAX_ROLLS_PER_DAY; i++) {
      expect(canRoll(s, 0, T0, 99)).toBeNull();
      roll(99);
    }
    expect(canRoll(s, 0, T0, 99)).toBe("already_rolled_today"); // capped
    expect(canRoll(s, 0, T0 + DAY, 1)).toBeNull();
  });
  it("older states without a roll count read as one roll used", () => {
    const s = road();
    s.partners[0].lastRollAt = T0;
    delete s.partners[0].rolls;
    expect(canRoll(s, 0, T0, 1)).toBe("already_rolled_today");
    expect(canRoll(s, 0, T0, 2)).toBeNull();
  });
});
