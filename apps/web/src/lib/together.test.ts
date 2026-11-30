import { describe, expect, it } from "vitest";
import { blocksOf, daysUntil, hourOf, hoursAhead, localDayStart, nextOverlap, slotsOf } from "./together";

const NOV30 = Date.UTC(2026, 10, 30, 12); // noon UTC

describe("together time maths", () => {
  it("finds local midnight in half-hour and whole-hour zones", () => {
    const k = localDayStart(NOV30, "Asia/Kolkata");
    expect(hourOf(k, "Asia/Kolkata")).toBe(0);
    expect(new Date(k).toISOString()).toBe("2026-11-29T18:30:00.000Z");
    expect(new Date(localDayStart(NOV30, "America/New_York", 1)).toISOString()).toBe("2026-12-01T05:00:00.000Z");
  });
  it("knows Kolkata is 10.5 hours ahead of New York in winter", () => {
    expect(hoursAhead(NOV30, "Asia/Kolkata", "America/New_York")).toBe(10.5);
  });
  it("round-trips slots and blocks", () => {
    const start = localDayStart(NOV30, "Asia/Kolkata");
    const slots = slotsOf([{ start: start + 3_600_000, end: start + 3 * 3_600_000, kind: "free" }], start, 48);
    expect(slots.filter(Boolean)).toHaveLength(4);
    expect(blocksOf(slots, start)).toEqual([{ start: start + 3_600_000, end: start + 3 * 3_600_000, kind: "free" }]);
  });
  it("finds the next overlap that has not ended", () => {
    const H = 3_600_000;
    const a = [{ start: NOV30 - 4 * H, end: NOV30 - 2 * H, kind: "free" as const }, { start: NOV30 + H, end: NOV30 + 3 * H, kind: "free" as const }];
    const b = [{ start: NOV30 - 4 * H, end: NOV30 + 2 * H, kind: "free" as const }];
    expect(nextOverlap(a, b, NOV30)).toEqual({ start: NOV30 + H, end: NOV30 + 2 * H });
  });
  it("counts days to a visit in local days", () => {
    expect(daysUntil(NOV30 + 3 * 86_400_000, NOV30, "UTC")).toBe(3);
  });
});
