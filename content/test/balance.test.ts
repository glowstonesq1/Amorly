import { describe, expect, it } from "vitest";
import { STYLES, SEEDS, median, pack, playSeason, type Style } from "./balance-sim";

const results = Object.fromEntries(
  STYLES.map((style) => [style, Array.from({ length: SEEDS }, (_, seed) => playSeason(seed, style))]),
) as Record<Style, { bond: number; ending: string }[]>;
const med = Object.fromEntries(STYLES.map((s) => [s, median(results[s].map((r) => r.bond))])) as Record<Style, number>;

describe("couple-v1 balance", () => {
  it("reports its numbers", () => {
    const dist = Object.fromEntries(
      STYLES.map((s) => [s, Object.fromEntries(pack.endings.map((e) => [e.id, results[s].filter((r) => r.ending === e.id).length]))]),
    );
    console.log("median Bond", med, "endings", JSON.stringify(dist));
  });

  it("reaches every Ending", () => {
    const reached = new Set(STYLES.flatMap((s) => results[s].map((r) => r.ending)));
    expect([...reached].sort()).toEqual(pack.endings.map((e) => e.id).sort());
  });

  it("orders median Bond generous > mixed > guarded", () => {
    expect(med.generous).toBeGreaterThan(med.mixed);
    expect(med.mixed).toBeGreaterThan(med.guarded);
  });

  it("does not always saturate for generous play", () => {
    expect(med.generous).toBeLessThanOrEqual(98);
  });

  it("keeps guarded play above the floor", () => {
    expect(med.guarded).toBeGreaterThanOrEqual(20);
  });
});
