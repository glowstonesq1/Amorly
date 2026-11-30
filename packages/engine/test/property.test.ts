import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BOND_MAX, BOND_MIN, apply, canRoll, createRoad, dayKey, type RoadState } from "../src";
import { content } from "./fixture";

const DAY = 24 * 3600_000;
const T0 = Date.parse("2026-01-01T12:00:00Z");
const tz = fc.constantFrom("Asia/Kolkata", "America/New_York", "Europe/Berlin", "Pacific/Auckland", "UTC");

// A step: which Partner acts, a die value, which option to pick, how many hours pass.
const step = fc.record({
  partner: fc.constantFrom(0 as const, 1 as const),
  value: fc.integer({ min: 1, max: 6 }),
  option: fc.integer({ min: 0, max: 2 }),
  hours: fc.integer({ min: 0, max: 30 }),
});

function play(seed: number, tzs: [string, string], steps: { partner: 0 | 1; value: number; option: number; hours: number }[]) {
  let s = createRoad({ pack: "fixture@1", seed, relationship: "couple", tone: "playful", companionKind: "plant", timezones: tzs });
  let now = T0;
  const rollsByDay = new Map<string, number>();
  for (const st of steps) {
    now += st.hours * 3600_000;
    const actions = [
      { type: "ROLL" as const, partner: st.partner, value: st.value, now },
      { type: "CHOOSE" as const, partner: st.partner, option: st.option, now },
      { type: "CONTINUE" as const, partner: st.partner, now },
      { type: "NAME_COMPANION" as const, partner: st.partner, nameRef: "blob:x", now },
    ];
    for (const a of actions) {
      const r = apply(s, a, content);
      if (!r.ok) continue;
      if (a.type === "ROLL") {
        const p = r.state.partners[a.partner];
        const key = `${a.partner}:${p.tz}:${dayKey(a.now, p.tz)}`;
        rollsByDay.set(key, (rollsByDay.get(key) ?? 0) + 1);
      }
      s = r.state;
    }
  }
  return { s, rollsByDay };
}

describe("engine properties", () => {
  it("keeps Bond in bounds, never rolls twice in a Day, keeps positions on the Road", () => {
    fc.assert(
      fc.property(fc.integer(), tz, tz, fc.array(step, { maxLength: 300 }), (seed, a, b, steps) => {
        const { s, rollsByDay } = play(seed, [a, b], steps);
        expect(s.bond).toBeGreaterThanOrEqual(BOND_MIN);
        expect(s.bond).toBeLessThanOrEqual(BOND_MAX);
        for (const n of rollsByDay.values()) expect(n).toBe(1);
        for (const p of s.partners) {
          expect(p.pos).toBeGreaterThanOrEqual(0);
          expect(p.pos).toBeLessThan(s.layout.length);
        }
        expect(s.storyCount).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 300 },
    );
  });

  it("always reaches a valid Ending when both Partners keep playing", () => {
    fc.assert(
      fc.property(fc.integer(), fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 60, maxLength: 60 }), fc.integer({ min: 0, max: 2 }), (seed, dice, option) => {
        let s: RoadState = createRoad({ pack: "fixture@1", seed, relationship: "couple", tone: "sweet", companionKind: "cat", timezones: ["Asia/Kolkata", "America/New_York"] });
        for (let day = 0; day < 60 && !s.ending; day++) {
          const now = T0 + day * DAY;
          for (const partner of [0, 1] as const) {
            if (canRoll(s, partner, now)) continue;
            s = (apply(s, { type: "ROLL", partner, value: dice[day]!, now }, content) as { state: RoadState }).state;
            for (const a of [
              { type: "CHOOSE" as const, partner, option, now },
              { type: "CHOOSE" as const, partner, option: 0, now },
              { type: "CONTINUE" as const, partner, now },
              { type: "NAME_COMPANION" as const, partner, nameRef: "blob:n", now },
            ]) {
              const r = apply(s, a, content);
              if (r.ok) s = r.state;
            }
            expect(s.partners[partner].pending).toBeNull();
          }
        }
        expect(content.endings.map((e) => e.id)).toContain(s.ending);
      }),
      { numRuns: 200 },
    );
  });

  it("is deterministic: same state and action give the same result", () => {
    fc.assert(
      fc.property(fc.integer(), fc.array(step, { maxLength: 80 }), (seed, steps) => {
        expect(play(seed, ["UTC", "UTC"], steps).s).toEqual(play(seed, ["UTC", "UTC"], steps).s);
      }),
    );
  });
});
