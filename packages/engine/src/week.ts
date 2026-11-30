// Our Week: each Partner marks coarse availability. Blocks are absolute instants (epoch ms),
// so each Device renders them in its own timezone and overlap is plain interval maths.
// Not Road rules, but pure and shared by the Worker and the PWA, so it lives here.

export type Availability = "free" | "maybe" | "busy";
export interface AvailBlock {
  start: number;
  end: number;
  kind: Availability;
}

export const SLOT_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
/** Blocks may start this far in the past (yesterday stays readable) ... */
export const WEEK_PAST_MS = 2 * DAY_MS;
/** ... and end this far ahead. */
export const WEEK_AHEAD_MS = 15 * DAY_MS;
export const MAX_BLOCKS = 300;
const KINDS: readonly Availability[] = ["free", "maybe", "busy"];

export function isAvailability(v: unknown): v is Availability {
  return typeof v === "string" && (KINDS as readonly string[]).includes(v);
}

/** Sort, drop empty blocks, let later blocks win where they overlap, merge touching blocks of one kind. */
export function normalize(blocks: readonly AvailBlock[]): AvailBlock[] {
  let out: AvailBlock[] = [];
  for (const b of blocks) {
    if (!(b.end > b.start)) continue;
    out = carve(out, b.start, b.end);
    out.push({ ...b });
  }
  out.sort((a, b) => a.start - b.start);
  const merged: AvailBlock[] = [];
  for (const b of out) {
    const last = merged[merged.length - 1];
    if (last && last.kind === b.kind && last.end >= b.start) last.end = Math.max(last.end, b.end);
    else merged.push({ ...b });
  }
  return merged;
}

/** Remove [from, to) from a block list, splitting blocks that straddle it. */
function carve(blocks: readonly AvailBlock[], from: number, to: number): AvailBlock[] {
  const out: AvailBlock[] = [];
  for (const b of blocks) {
    if (b.end <= from || b.start >= to) {
      out.push(b);
      continue;
    }
    if (b.start < from) out.push({ ...b, end: from });
    if (b.end > to) out.push({ ...b, start: to });
  }
  return out;
}

/** Replace everything in [from, to) with `incoming` (clipped to the range). */
export function replaceRange(existing: readonly AvailBlock[], from: number, to: number, incoming: readonly AvailBlock[]): AvailBlock[] {
  const kept = carve(existing, from, to);
  const added = incoming
    .map((b) => ({ ...b, start: Math.max(b.start, from), end: Math.min(b.end, to) }))
    .filter((b) => b.end > b.start);
  return normalize([...kept, ...added]);
}

/** Drop what ended before the readable window. */
export function prune(blocks: readonly AvailBlock[], now: number): AvailBlock[] {
  return blocks.filter((b) => b.end > now - WEEK_PAST_MS);
}

/** Validate a client range edit. Returns null for anything malformed. */
export function checkWeekEdit(
  raw: { from?: unknown; to?: unknown; blocks?: unknown },
  now: number,
): { from: number; to: number; blocks: AvailBlock[] } | null {
  const { from, to, blocks } = raw;
  const aligned = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n % SLOT_MS === 0;
  if (!aligned(from) || !aligned(to) || to <= from) return null;
  if (from < now - WEEK_PAST_MS - SLOT_MS || to > now + WEEK_AHEAD_MS + DAY_MS || to - from > 3 * DAY_MS) return null;
  if (!Array.isArray(blocks) || blocks.length > 96) return null;
  const out: AvailBlock[] = [];
  for (const b of blocks as unknown[]) {
    if (typeof b !== "object" || b === null) return null;
    const { start, end, kind } = b as Record<string, unknown>;
    if (!aligned(start) || !aligned(end) || end <= start || !isAvailability(kind)) return null;
    if (start < from || end > to) return null;
    out.push({ start, end, kind });
  }
  return { from, to, blocks: out };
}

/** Intervals where both lists have one of `kinds` at once. Inputs must be normalized. */
export function overlap(
  a: readonly AvailBlock[],
  b: readonly AvailBlock[],
  kinds: readonly Availability[] = ["free"],
): { start: number; end: number }[] {
  const A = a.filter((x) => kinds.includes(x.kind));
  const B = b.filter((x) => kinds.includes(x.kind));
  const out: { start: number; end: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < A.length && j < B.length) {
    const s = Math.max(A[i]!.start, B[j]!.start);
    const e = Math.min(A[i]!.end, B[j]!.end);
    if (e > s) {
      const last = out[out.length - 1];
      if (last && last.end === s) last.end = e;
      else out.push({ start: s, end: e });
    }
    if (A[i]!.end < B[j]!.end) i++;
    else j++;
  }
  return out;
}

export function kindAt(blocks: readonly AvailBlock[], t: number): Availability | null {
  for (const b of blocks) if (b.start <= t && t < b.end) return b.kind;
  return null;
}
