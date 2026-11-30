import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractJson, parseArgs, validateTiles } from "../generate";
import { loadPack } from "../index";

const pack = loadPack(JSON.parse(readFileSync(new URL("../packs/couple-v1.json", import.meta.url), "utf8")));
const good = {
  id: "draft-one", kind: "choice", tone: "sweet", relationship: "couple", weight: 1,
  text: "{partner}'s train station is a name you can say now.",
  options: [{ label: "Say it out loud", effects: { bond: 2 } }, { label: "Keep guessing the spelling", effects: { bond: -1 } }],
};

describe("generate helpers", () => {
  it("extracts JSON from fenced replies", () => {
    expect(extractJson("Here:\n```json\n[{\"a\":1}]\n```")).toEqual([{ a: 1 }]);
  });
  it("accepts a good tile and rejects bad ones with reasons", () => {
    const bad = { ...good, id: "draft-two", text: "Call her now" };
    const dup = { ...good, id: "shop-window" };
    const { valid, rejected } = validateTiles([good, bad, dup, { id: "x" }], pack);
    expect(valid.map((t) => t.id)).toEqual(["draft-one"]);
    expect(rejected.map((r) => r.id)).toEqual(["draft-two", "shop-window", "x"]);
  });
  it("validates arguments", () => {
    expect(parseArgs(["--brief", "x", "--model", "gpt"])).toHaveProperty("error");
    expect(parseArgs(["--brief", "x"])).toMatchObject({ model: "claude-sonnet-5-5", count: 20 });
  });
});
