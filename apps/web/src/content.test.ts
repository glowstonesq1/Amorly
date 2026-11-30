import { describe, expect, it } from "vitest";
import { render as real, loadPack } from "@amorly/content";
import { pack, render, roadContent } from "./content";

describe("content module", () => {
  it("ships a pack that passes the content schema", () => {
    expect(() => loadPack(pack)).not.toThrow();
    expect(roadContent.tiles.length).toBeGreaterThan(5);
  });

  it("render() matches @amorly/content render() for every line and Companion", () => {
    for (const kind of ["cat", "dog", "baby", "plant"] as const) {
      const ctx = { me: "Asha", partner: "Ben", companionKind: kind, companionName: kind === "cat" ? "Miso" : null };
      for (const tile of pack.tiles) {
        expect(render(tile, ctx)).toBe(real(tile, ctx));
        for (const o of tile.options ?? []) expect(render({ text: o.label }, ctx)).toBe(real({ text: o.label }, ctx));
      }
      for (const b of pack.companionBeats) expect(render(b, ctx)).toBe(real(b, ctx));
    }
  });
});
