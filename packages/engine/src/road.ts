import { dayKey, isValidTimezone } from "./day";
import type {
  Action,
  ApplyResult,
  CompanionKind,
  PartnerIndex,
  PartnerState,
  Relationship,
  Requires,
  RoadContent,
  RoadError,
  RoadState,
  RoadTile,
  NewStoryEntry,
  StoryEntry,
  TileKind,
  Tone,
} from "./types";

export const BOND_MIN = 0;
export const BOND_MAX = 100;
export const BOND_START = 50;
export const MEETING_BOND = 3;
export const COMPANION_ARRIVED_FLAG = "companion.arrived";
const DEFAULT_LENGTH = 60;

/** Deterministic hash of (seed, n) to [0, 1). splitmix32-style. */
function rand(seed: number, n: number): number {
  let z = (seed + Math.imul(n + 1, 0x9e3779b9)) | 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  z ^= z >>> 16;
  return (z >>> 0) / 4294967296;
}

export interface NewRoad {
  pack: string;
  seed: number;
  relationship: Relationship;
  tone: Tone;
  companionKind: CompanionKind;
  timezones: [string, string];
  length?: number;
}

export function createRoad(opts: NewRoad): RoadState {
  const length = opts.length ?? DEFAULT_LENGTH;
  if (length < 8) throw new Error("Road too short");
  for (const tz of opts.timezones) if (!isValidTimezone(tz)) throw new Error(`Bad timezone ${tz}`);
  const seed = opts.seed | 0; // normalise once: layout and draws must agree after a JSON round trip
  const last = length - 1;
  const milestones = new Set([0, last, ...[0.25, 0.5, 0.75].map((q) => Math.round(last * q))]);
  const layout: TileKind[] = Array.from({ length }, (_, i) => {
    if (milestones.has(i)) return "milestone";
    const r = rand(seed, -1 - i);
    if (i >= 8 && r < 0.1) return "companion";
    if (r < 0.28) return "moment";
    return "choice";
  });
  const partner = (tz: string): PartnerState => ({
    pos: 0,
    tz,
    lastRollAt: null,
    pending: null,
    finished: false,
  });
  return {
    version: 1,
    pack: opts.pack,
    seed,
    draws: 0,
    relationship: opts.relationship,
    tone: opts.tone,
    companionKind: opts.companionKind,
    layout,
    bond: BOND_START,
    flags: [],
    used: [],
    partners: [partner(opts.timezones[0]), partner(opts.timezones[1])],
    companion: null,
    storyCount: 0,
    ending: null,
  };
}

export function meets(req: Requires | undefined, flags: readonly string[]): boolean {
  if (!req) return true;
  const has = (f: string) => flags.includes(f);
  if (req.all && !req.all.every(has)) return false;
  if (req.any && req.any.length > 0 && !req.any.some(has)) return false;
  if (req.none && req.none.some(has)) return false;
  return true;
}

function toneFits(spaceTone: Tone, tileTone: Tone): boolean {
  return spaceTone === "playful" || tileTone === "sweet";
}

/** Can this Partner roll right now? Useful for UI; `apply` enforces the same rule. */
export const MAX_ROLLS_PER_DAY = 4; // 1 daily + up to 3 bonuses (Daily Moment, Postcard reply, Arcade)

/** Rolls already taken in the Partner's current Day. */
export function rollsToday(state: RoadState, partner: PartnerIndex, now: number): number {
  const p = state.partners[partner];
  if (p.lastRollAt === null) return 0;
  if (now < p.lastRollAt) return Infinity; // clock went backwards: treat as used up
  return dayKey(now, p.tz) <= dayKey(p.lastRollAt, p.tz) ? (p.rolls ?? 1) : 0;
}

export function canRoll(state: RoadState, partner: PartnerIndex, now: number, allowance = 1): RoadError | null {
  const p = state.partners[partner];
  if (state.ending) return "season_over";
  if (p.finished) return "finished";
  if (p.pending) return "pending_unresolved";
  const cap = Math.max(1, Math.min(MAX_ROLLS_PER_DAY, Math.floor(allowance)));
  if (rollsToday(state, partner, now) >= cap) return "already_rolled_today";
  return null;
}

export function lastPosition(state: RoadState): number {
  return state.layout.length - 1;
}

/**
 * Apply one intent. Pure: returns a new state and the Story Entries it produced,
 * or an error code. Never throws for expected rule violations.
 */
export function apply(state: RoadState, action: Action, content: RoadContent): ApplyResult {
  const s: RoadState = JSON.parse(JSON.stringify(state)); // state is plain JSON by design
  const entries: StoryEntry[] = [];
  const err = (error: RoadError): ApplyResult => ({ ok: false, error });
  const write = (e: NewStoryEntry) => {
    entries.push({ ...e, seq: s.storyCount++ } as StoryEntry);
  };
  if (action.partner !== 0 && action.partner !== 1) return err("bad_partner");
  if ("now" in action && !Number.isFinite(action.now)) return err("bad_time");
  const me = s.partners[action.partner];

  switch (action.type) {
    case "SET_TIMEZONE": {
      if (!isValidTimezone(action.tz)) return err("bad_timezone");
      me.tz = action.tz;
      break;
    }

    case "ROLL": {
      const blocked = canRoll(s, action.partner, action.now, action.allowance ?? 1);
      if (blocked) return err(blocked);
      const used = rollsToday(s, action.partner, action.now);
      if (!Number.isInteger(action.value) || action.value < 1 || action.value > 6) return err("bad_value");
      const last = lastPosition(s);
      me.pos = Math.min(me.pos + action.value, last);
      me.lastRollAt = action.now;
      me.rolls = used + 1;
      const other = s.partners[action.partner === 0 ? 1 : 0];

      if (me.pos === last) {
        me.finished = true;
        write({ kind: "finish", partner: action.partner, at: action.now, bondDelta: 0 });
        if (other.finished && !end(s, content, action.now, write)) return err("bad_content");
      } else if (other.pos === me.pos) {
        // A meeting outranks whatever Tile is here, milestones included.
        if (!s.companion) {
          s.companion = { stage: 0, nameRef: null };
          if (!s.flags.includes(COMPANION_ARRIVED_FLAG)) s.flags.push(COMPANION_ARRIVED_FLAG);
        } else {
          // Stage 0 is only ever the arrival; later meetings are stage 1+ even with thin content.
          s.companion.stage = Math.max(1, Math.min(s.companion.stage + 1, content.companionStages));
        }
        me.pending = { type: "companion", stage: s.companion.stage };
      } else {
        const tile = draw(s, content, s.layout[me.pos]!);
        if (tile) {
          me.pending = { type: "tile", tileId: tile.id, kind: tile.kind };
          if (!s.used.includes(tile.id)) s.used.push(tile.id);
        } else {
          write({ kind: "rest", pos: me.pos, partner: action.partner, at: action.now, bondDelta: 0 });
        }
      }
      break;
    }

    case "CHOOSE": {
      const pending = me.pending;
      if (!pending) return err("no_pending");
      if (pending.type !== "tile" || pending.kind !== "choice") return err("wrong_action_for_pending");
      const tile = content.tiles.find((t) => t.id === pending.tileId);
      if (!tile?.options) return err("bad_content");
      const option = tile.options[action.option];
      if (!Number.isInteger(action.option) || !option) return err("bad_option");
      const delta = moveBond(s, option.effects.bond);
      for (const f of option.effects.clearFlags ?? []) s.flags = s.flags.filter((x) => x !== f);
      for (const f of option.effects.setFlags ?? []) if (!s.flags.includes(f)) s.flags.push(f);
      me.pending = null;
      write({ kind: "tile", tileId: pending.tileId, option: action.option, partner: action.partner, at: action.now, bondDelta: delta });
      break;
    }

    case "CONTINUE": {
      const pending = me.pending;
      if (!pending) return err("no_pending");
      const vanished = pending.type === "tile" && !content.tiles.some((t) => t.id === pending.tileId);
      if (pending.type === "tile" && (pending.kind !== "choice" || vanished)) {
        write({ kind: "tile", tileId: pending.tileId, option: null, partner: action.partner, at: action.now, bondDelta: 0 });
      } else if (pending.type === "companion" && pending.stage > 0) {
        const delta = moveBond(s, MEETING_BOND);
        write({ kind: "companion", stage: pending.stage, partner: null, at: action.now, bondDelta: delta });
      } else {
        return err("wrong_action_for_pending");
      }
      me.pending = null;
      break;
    }

    case "NAME_COMPANION": {
      // Either Partner may name the Companion while it is unnamed; the first name wins.
      if (!s.companion || s.companion.nameRef !== null) return err("wrong_action_for_pending");
      if (!action.nameRef) return err("bad_value");
      s.companion.nameRef = action.nameRef;
      for (const p of s.partners) if (p.pending?.type === "companion" && p.pending.stage === 0) p.pending = null;
      const delta = moveBond(s, MEETING_BOND);
      write({ kind: "companion", stage: 0, partner: null, at: action.now, bondDelta: delta });
      break;
    }
  }

  return { ok: true, state: s, entries };
}

function moveBond(s: RoadState, delta: number): number {
  const before = s.bond;
  s.bond = Math.max(BOND_MIN, Math.min(BOND_MAX, s.bond + delta));
  return s.bond - before;
}

function eligible(s: RoadState, content: RoadContent, kind: TileKind): RoadTile[] {
  return content.tiles.filter(
    (t) =>
      t.kind === kind &&
      t.relationship === s.relationship &&
      toneFits(s.tone, t.tone) &&
      t.weight > 0 &&
      meets(t.requires, s.flags),
  );
}

/** Pick a Tile for a position kind: unused first, then reuse; falls back to a Choice tile. */
function draw(s: RoadState, content: RoadContent, kind: TileKind): RoadTile | null {
  for (const k of kind === "choice" ? [kind] : [kind, "choice" as const]) {
    const all = eligible(s, content, k);
    const fresh = all.filter((t) => !s.used.includes(t.id));
    const pool = fresh.length > 0 ? fresh : k === "milestone" ? [] : all;
    if (pool.length === 0) continue;
    const total = pool.reduce((n, t) => n + t.weight, 0);
    let r = rand(s.seed, s.draws++) * total;
    for (const t of pool) {
      r -= t.weight;
      if (r < 0) return t;
    }
    return pool[pool.length - 1]!;
  }
  return null;
}

/** The first Ending (pack order) whose conditions hold; the last matching-relationship Ending otherwise. */
export function pickEnding(s: Pick<RoadState, "flags" | "bond" | "relationship">, content: RoadContent): string | null {
  const mine = content.endings.filter((e) => e.relationship === s.relationship);
  const hit = mine.find(
    (e) =>
      meets(e.requires, s.flags) &&
      (e.bond?.min === undefined || s.bond >= e.bond.min) &&
      (e.bond?.max === undefined || s.bond <= e.bond.max),
  );
  return (hit ?? mine[mine.length - 1])?.id ?? null;
}

function end(
  s: RoadState,
  content: RoadContent,
  now: number,
  write: (e: NewStoryEntry) => void,
): boolean {
  const ending = pickEnding(s, content);
  if (!ending) return false;
  s.ending = ending;
  write({ kind: "ending", endingId: ending, partner: null, at: now, bondDelta: 0 });
  return true;
}
