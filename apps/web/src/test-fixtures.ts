import { createRoad, firstHunt, firstTrivia, huntView, triviaView } from "@amorly/engine";
import type { SpaceView } from "@amorly/protocol";
import { huntIds, pack, packRef, triviaIds } from "@/content";

export const linePrompt = pack.daily.find((d) => d.type === "line")!;

export function makeView(over: Partial<SpaceView> = {}): SpaceView {
  return {
    spaceId: "sp_test",
    me: 0,
    status: "active",
    relationship: "couple",
    tone: "sweet",
    companionKind: "cat",
    createdAt: Date.UTC(2026, 10, 1),
    expiresAt: null,
    graceEndsAt: null,
    keepGoing: [],
    duration: null,
    partners: [
      { joined: true, name: "Asha", tz: "Asia/Kolkata", city: null, lat: null, lon: null },
      { joined: true, name: "Ben", tz: "Europe/Berlin", city: null, lat: null, lon: null },
    ],
    road: createRoad({ pack: packRef, seed: 7, relationship: "couple", tone: "sweet", companionKind: "cat", timezones: ["Asia/Kolkata", "Europe/Berlin"] }),
    companionName: null,
    canRoll: null,
    story: [],
    daily: { day: "2026-11-30", promptId: linePrompt.id, mine: null, theirs: null, theyAnswered: false, myReaction: null, theirReaction: null },
    pendingInvite: null,
    pendingRebind: null,
    week: [[], []],
    visit: null,
    postcards: [],
    rolls: { used: 0, allowed: 1, bonuses: [] },
    arcade: { hunt: huntView(firstHunt(7, huntIds), 0), trivia: triviaView(firstTrivia(7, triviaIds), 0) },
    games: { active: [], past: [] },
    ...over,
  };
}
