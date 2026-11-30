import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { checkWeekEdit, kindAt, normalize, overlap, replaceRange, SLOT_MS, type AvailBlock } from "./week";

const H = 3_600_000;
const T0 = 1_800_000_000_000 - (1_800_000_000_000 % SLOT_MS);
const b = (s: number, e: number, kind: AvailBlock["kind"] = "free"): AvailBlock => ({ start: T0 + s * H, end: T0 + e * H, kind });

describe("normalize", () => {
  it("merges touching blocks of the same kind and lets later blocks win", () => {
    expect(normalize([b(0, 2), b(2, 3), b(1, 2, "busy")])).toEqual([b(0, 1), b(1, 2, "busy"), b(2, 3)]);
  });
  it("drops empty blocks", () => {
    expect(normalize([b(2, 2), b(3, 1)])).toEqual([]);
  });
});

describe("replaceRange", () => {
  it("only touches the edited range", () => {
    const before = [b(0, 10, "busy")];
    expect(replaceRange(before, T0 + 2 * H, T0 + 4 * H, [b(2, 3)])).toEqual([b(0, 2, "busy"), b(2, 3), b(4, 10, "busy")]);
  });
  it("clips incoming blocks to the range", () => {
    expect(replaceRange([], T0, T0 + H, [b(-1, 5)])).toEqual([b(0, 1)]);
  });
});

describe("overlap", () => {
  it("finds the shared free time across two lists", () => {
    expect(overlap([b(0, 3), b(5, 8)], [b(2, 6), b(7, 9)])).toEqual([
      { start: T0 + 2 * H, end: T0 + 3 * H },
      { start: T0 + 5 * H, end: T0 + 6 * H },
      { start: T0 + 7 * H, end: T0 + 8 * H },
    ]);
  });
  it("ignores maybe and busy by default", () => {
    expect(overlap([b(0, 3, "maybe")], [b(0, 3)])).toEqual([]);
  });
  it("is symmetric and every overlap instant is free for both", () => {
    const blocks = fc.array(fc.record({ s: fc.integer({ min: 0, max: 40 }), l: fc.integer({ min: 1, max: 6 }), k: fc.constantFrom("free", "maybe", "busy") as fc.Arbitrary<AvailBlock["kind"]> }), { maxLength: 12 }).map((xs) => normalize(xs.map((x) => b(x.s / 2, (x.s + x.l) / 2, x.k))));
    fc.assert(
      fc.property(blocks, blocks, (x, y) => {
        const o = overlap(x, y);
        expect(o).toEqual(overlap(y, x));
        for (const r of o) for (let t = r.start; t < r.end; t += SLOT_MS) expect([kindAt(x, t), kindAt(y, t)]).toEqual(["free", "free"]);
      }),
    );
  });
});

describe("checkWeekEdit", () => {
  const now = T0;
  it("accepts an aligned edit inside the window", () => {
    expect(checkWeekEdit({ from: T0, to: T0 + 24 * H, blocks: [b(1, 2)] }, now)).not.toBeNull();
  });
  it("rejects misaligned, out-of-range, too-wide or malformed edits", () => {
    expect(checkWeekEdit({ from: T0 + 1, to: T0 + H, blocks: [] }, now)).toBeNull();
    expect(checkWeekEdit({ from: T0, to: T0 + H, blocks: [b(0, 2)] }, now)).toBeNull();
    expect(checkWeekEdit({ from: T0, to: T0 + 80 * H, blocks: [] }, now)).toBeNull();
    expect(checkWeekEdit({ from: T0 + 40 * 24 * H, to: T0 + 41 * 24 * H, blocks: [] }, now)).toBeNull();
    expect(checkWeekEdit({ from: T0, to: T0 + H, blocks: [{ start: T0, end: T0 + H, kind: "nope" }] }, now)).toBeNull();
  });
});
