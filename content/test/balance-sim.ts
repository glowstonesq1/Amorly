// Plays a whole Season with the real engine. Shared by balance.test.ts and tuning scripts.
import { readFileSync } from "node:fs";
import { apply, canRoll, createRoad, type RoadState, type Tone } from "@amorly/engine";
import { loadPack, roadContent } from "../index";

export const pack = loadPack(JSON.parse(readFileSync(new URL("../packs/couple-v1.json", import.meta.url), "utf8")));
const content = roadContent(pack);
const DAY = 86_400_000;
export const SEEDS = 300;

export type Style = "generous" | "guarded" | "mixed";
export const STYLES: Style[] = ["generous", "guarded", "mixed"];

/** Cheap deterministic hash so "mixed" is a fair coin per decision, not a pattern the Road could line up with. */
function hash(a: number, b: number): number {
  let z = (Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0;
  z = Math.imul(z ^ (z >>> 15), 0x2c1b3c6d) >>> 0;
  z = Math.imul(z ^ (z >>> 12), 0x297a2d39) >>> 0;
  return (z ^ (z >>> 15)) >>> 0;
}

export function playSeason(seed: number, style: Style, tone: Tone = "playful") {
  const kinds = ["cat", "dog", "baby", "plant"] as const;
  let s: RoadState = createRoad({
    pack: "couple-v1@1", seed, relationship: "couple", tone,
    companionKind: kinds[seed % 4]!, timezones: ["Asia/Kolkata", "Europe/Berlin"],
  });
  for (let day = 0; !s.ending; day++) {
    if (day > 400) throw new Error(`season did not finish for seed ${seed}`);
    const now = Date.UTC(2026, 0, 1, 12) + day * DAY;
    for (const partner of [0, 1] as const) {
      if (canRoll(s, partner, now)) continue;
      const value = 1 + (hash(seed, day * 2 + partner) % 6);
      s = (apply(s, { type: "ROLL", partner, value, now }, content) as { state: RoadState }).state;
      const pending = s.partners[partner].pending;
      const tile = pending?.type === "tile" ? content.tiles.find((t) => t.id === pending.tileId) : undefined;
      const bonds = tile?.options?.map((o) => o.effects.bond) ?? [0];
      const pick =
        style === "generous" ? bonds.indexOf(Math.max(...bonds))
        : style === "guarded" ? bonds.indexOf(Math.min(...bonds))
        : hash(seed * 31 + day, partner + 5) % bonds.length;
      for (const a of [
        { type: "CHOOSE" as const, partner, option: pick, now },
        { type: "CONTINUE" as const, partner, now },
        { type: "NAME_COMPANION" as const, partner, nameRef: "blob:n", now },
      ]) {
        const r = apply(s, a, content);
        if (r.ok) s = r.state;
      }
    }
  }
  return { bond: s.bond, ending: s.ending! };
}

export const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  return (v[(v.length - 1) >> 1]! + v[v.length >> 1]!) / 2;
};
