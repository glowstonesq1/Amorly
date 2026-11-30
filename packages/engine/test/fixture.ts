import type { RoadContent } from "../src";

const choice = (id: string, bonds: number[], extra: Partial<RoadContent["tiles"][number]> = {}) => ({
  id,
  kind: "choice" as const,
  tone: "sweet" as const,
  relationship: "couple" as const,
  weight: 1,
  options: bonds.map((bond) => ({ effects: { bond } })),
  ...extra,
});

export const content: RoadContent = {
  companionStages: 3,
  tiles: [
    choice("c1", [5, -3]),
    choice("c2", [2, 4]),
    choice("trip", [6, 0], {
      options: [{ effects: { bond: 6, setFlags: ["roadtrip"] } }, { effects: { bond: 0 } }],
    }),
    choice("after-trip", [8, -8], { requires: { all: ["roadtrip"] } }),
    choice("spicy", [10, -10], { tone: "playful" }),
    choice("friends-only", [1], { relationship: "friends" }),
    { id: "m1", kind: "moment", tone: "sweet", relationship: "couple", weight: 1 },
    { id: "ms1", kind: "milestone", tone: "sweet", relationship: "couple", weight: 1 },
    { id: "comp1", kind: "companion", tone: "sweet", relationship: "couple", weight: 1, requires: { all: ["companion.arrived"] } },
  ],
  endings: [
    { id: "adventurers", relationship: "couple", requires: { all: ["roadtrip"] }, bond: { min: 60 } },
    { id: "steady", relationship: "couple", bond: { min: 50 } },
    { id: "still-learning", relationship: "couple" },
  ],
};
