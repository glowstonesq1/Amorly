// Shapes the engine needs from content. Content packs carry more (text, labels);
// the engine only reads mechanics, so it never touches personal or display text.

export type TileKind = "choice" | "moment" | "milestone" | "companion";
export type Tone = "sweet" | "playful";
export type Relationship = "couple" | "friends";
export type CompanionKind = "cat" | "dog" | "baby" | "plant";
export type PartnerIndex = 0 | 1;

export interface Requires {
  all?: readonly string[];
  any?: readonly string[];
  none?: readonly string[];
}

export interface Effects {
  bond: number;
  setFlags?: readonly string[];
  clearFlags?: readonly string[];
}

export interface RoadTile {
  id: string;
  kind: TileKind;
  tone: Tone;
  relationship: Relationship;
  requires?: Requires;
  weight: number;
  options?: readonly { effects: Effects }[];
}

export interface RoadEnding {
  id: string;
  relationship: Relationship;
  requires?: Requires;
  bond?: { min?: number; max?: number };
}

export interface RoadContent {
  tiles: readonly RoadTile[];
  endings: readonly RoadEnding[];
  /** Number of Companion stages after arrival (stage 0). */
  companionStages: number;
}

export type Pending =
  | { type: "tile"; tileId: string; kind: TileKind }
  | { type: "companion"; stage: number };

export interface PartnerState {
  pos: number;
  tz: string;
  /** Instant of the last Roll. Compared as Days in the Partner's current timezone, so changing timezone cannot grant extra Rolls. */
  lastRollAt: number | null;
  /** Rolls taken on the Day of lastRollAt. Missing on older states, which means 1. */
  rolls?: number;
  pending: Pending | null;
  finished: boolean;
}

export interface RoadState {
  version: 1;
  /** `packId@version` the Road was created with. The DO refuses to apply a different pack silently. */
  pack: string;
  seed: number;
  draws: number;
  relationship: Relationship;
  tone: Tone;
  companionKind: CompanionKind;
  layout: TileKind[];
  bond: number;
  flags: string[];
  used: string[];
  partners: [PartnerState, PartnerState];
  /** null until the Partners first meet on a Tile. nameRef points to a ContentBlob. */
  companion: { stage: number; nameRef: string | null } | null;
  storyCount: number;
  ending: string | null;
}

export type StoryEntry = {
  seq: number;
  at: number;
  partner: PartnerIndex | null;
  bondDelta: number;
} & (
  | { kind: "tile"; tileId: string; option: number | null }
  | { kind: "companion"; stage: number }
  | { kind: "rest"; pos: number }
  | { kind: "finish" }
  | { kind: "ending"; endingId: string }
);

/** A Story Entry before it is numbered. */
export type NewStoryEntry = StoryEntry extends infer E ? (E extends StoryEntry ? Omit<E, "seq"> : never) : never;

export type Action =
  | { type: "ROLL"; partner: PartnerIndex; value: number; now: number; /** Rolls allowed today; the server grants a bonus for connecting. Default 1. */ allowance?: number }
  | { type: "CHOOSE"; partner: PartnerIndex; option: number; now: number }
  | { type: "CONTINUE"; partner: PartnerIndex; now: number }
  | { type: "NAME_COMPANION"; partner: PartnerIndex; nameRef: string; now: number }
  | { type: "SET_TIMEZONE"; partner: PartnerIndex; tz: string };

export type RoadError =
  | "season_over"
  | "finished"
  | "already_rolled_today"
  | "pending_unresolved"
  | "no_pending"
  | "wrong_action_for_pending"
  | "bad_option"
  | "bad_value"
  | "bad_timezone"
  | "bad_partner"
  | "bad_time"
  | "bad_content";

export type ApplyResult =
  | { ok: true; state: RoadState; entries: StoryEntry[] }
  | { ok: false; error: RoadError };
