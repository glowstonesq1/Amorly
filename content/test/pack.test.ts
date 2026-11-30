import { readFileSync } from "node:fs";
import { apply, canRoll, createRoad, type RoadState } from "@amorly/engine";
import { describe, expect, it } from "vitest";
import { loadPack, lintPack, render, roadContent, type Pack } from "../index";

const sample = loadPack(JSON.parse(readFileSync(new URL("../packs/couple-sample.json", import.meta.url), "utf8")));
const clone = (): Pack => JSON.parse(JSON.stringify(sample));

describe("sample pack", () => {
  it("passes lint", () => {
    expect(lintPack(sample)).toEqual([]);
  });

  it("has 10 Road tiles", () => {
    expect(sample.tiles).toHaveLength(10);
  });

  it("can reach every Ending through real play", () => {
    const content = roadContent(sample);
    const reached = new Set<string>();
    const DAY = 86_400_000;
    for (let seed = 0; seed < 400 && reached.size < sample.endings.length; seed++) {
      let s: RoadState = createRoad({ pack: "couple-sample@1", seed, relationship: "couple", tone: "playful", companionKind: "cat", timezones: ["Asia/Kolkata", "Europe/Berlin"] });
      for (let day = 0; !s.ending; day++) {
        const now = Date.UTC(2026, 0, 1, 12) + day * DAY;
        for (const partner of [0, 1] as const) {
          if (canRoll(s, partner, now)) continue;
          s = (apply(s, { type: "ROLL", partner, value: 1 + ((seed * 7 + day * 3 + partner) % 6), now }, content) as { state: RoadState }).state;
          const pending = s.partners[partner].pending;
          const tile = pending?.type === "tile" ? content.tiles.find((t) => t.id === pending.tileId) : undefined;
          // Three play styles: generous (highest Bond option), guarded (lowest), mixed.
          const bonds = tile?.options?.map((o) => o.effects.bond) ?? [0];
          const style = seed % 3;
          const pick = style === 0 ? bonds.indexOf(Math.max(...bonds)) : style === 1 ? bonds.indexOf(Math.min(...bonds)) : (seed + day) % bonds.length;
          for (const a of [
            { type: "CHOOSE" as const, partner, option: pick, now },
            { type: "CHOOSE" as const, partner, option: 0, now },
            { type: "CONTINUE" as const, partner, now },
            { type: "NAME_COMPANION" as const, partner, nameRef: "blob:n", now },
          ]) {
            const r = apply(s, a, content);
            if (r.ok) s = r.state;
          }
        }
      }
      reached.add(s.ending);
    }
    expect([...reached].sort()).toEqual(sample.endings.map((e) => e.id).sort());
  });
});

describe("lint", () => {
  it("flags a Tile that requires a Flag nothing sets", () => {
    const p = clone();
    p.tiles[2]!.requires = { all: ["never-set"] };
    expect(lintPack(p)).toContainEqual({ where: "tile parcel-opened", message: 'requires flag "never-set" that nothing sets' });
  });

  it("flags banned and gendered words, unknown tokens and long text", () => {
    const p = clone();
    p.tiles[0]!.text = "Call her, {sweetheart}! " + "x".repeat(200);
    const messages = lintPack(p).map((i) => i.message);
    expect(messages).toContain('banned word "her"');
    expect(messages).toContain("unknown token {sweetheart}");
    expect(messages.some((m) => m.startsWith("too long"))).toBe(true);
  });

  it("catches inflections and quoted words", () => {
    for (const bad of ["Ask herself", "the wives", "two husbands", "praying hard", "Say 'her' name", "she'll call"]) {
      const p = clone();
      p.tiles[0]!.text = bad;
      expect(lintPack(p).length, bad).toBeGreaterThan(0);
    }
  });

  it("flags impossible Ending conditions", () => {
    const p = clone();
    p.endings[0]!.bond = { min: 80, max: 20 };
    p.endings[1]!.requires = { all: ["early-calls"], none: ["early-calls"] };
    const messages = lintPack(p).map((i) => i.message);
    expect(messages).toContain("Bond range 80..20 can never match (Bond is 0..100)");
    expect(messages).toContain('flag "early-calls" is in both all and none; can never match');
  });

  it("does not flag words that merely contain a banned word", () => {
    const p = clone();
    p.tiles[0]!.text = "The weather there is sheer rain, they said the rice is cheap, and this, there, history, the theme.";
    expect(lintPack(p)).toEqual([]);
  });

  it("requires an unconditional fallback Ending last", () => {
    const p = clone();
    p.endings.reverse();
    expect(lintPack(p).map((i) => i.message)).toContain("the last Ending is the fallback and must have no conditions");
  });

  it("rejects a choice tile with one option at the schema level", () => {
    const p = clone() as unknown as { tiles: { options?: unknown[] }[] };
    p.tiles[0]!.options = p.tiles[0]!.options!.slice(0, 1);
    expect(() => loadPack(p)).toThrow();
  });
});

describe("render", () => {
  const ctx = { me: "Asha", partner: "Jonas", companionKind: "plant" as const, companionName: "Fern" };

  it("fills tokens and prefers the Companion variant", () => {
    const tile = sample.tiles.find((t) => t.id === "companion-and-the-letter")!;
    expect(render(tile, ctx)).toBe("Fern has leaned toward the last thing Jonas sent you, like it's the sun.");
    expect(render(tile, { ...ctx, companionKind: "dog" })).toBe("Fern has taken a great interest in the last thing Jonas sent you.");
  });

  it("names the Companion by kind before it has a name", () => {
    expect(render({ text: "{companionName} yawns." }, { ...ctx, companionKind: "dog", companionName: null })).toBe("your puppy yawns.");
  });
});
