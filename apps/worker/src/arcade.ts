// Arcade rules, pure. The Space DO stores one Round per game (kv `arcade:<game>`) and calls these.
// Shared shape: both Partners answer the same prompt; nothing of the other's answer is visible until
// both have; then either may start the next round. `together` counts completed rounds and never resets.
import type { PartnerIndex } from "@amorly/engine";
import type { ArcadeGameType, ArcadeStatus, HuntGame, TriviaGame, TriviaPick } from "@amorly/protocol";

type Slot = PartnerIndex;
const other = (s: Slot): Slot => (s === 0 ? 1 : 0);

export interface Round<A> {
  round: number;
  promptId: string;
  answers: Partial<Record<Slot, A & { at: number }>>;
  doneAt: number | null;
  together: number;
}
export type HuntRound = Round<{ blobId: string }>;
export type TriviaRound = Round<TriviaPick> & { right: [number, number] }; // right[s]: rounds s guessed the other correctly

/** FNV-1a, enough to give each Space its own starting point in the prompt list. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Walk the list in order from a per-Space offset: no repeats until every prompt has been played. */
export function promptFor(seed: number, game: ArcadeGameType, round: number, ids: readonly string[]): string {
  if (ids.length === 0) return "";
  return ids[(hash(`${seed}:${game}`) + round - 1) % ids.length]!;
}

export function firstHunt(seed: number, ids: readonly string[]): HuntRound {
  return { round: 1, promptId: promptFor(seed, "hunt", 1, ids), answers: {}, doneAt: null, together: 0 };
}
export function firstTrivia(seed: number, ids: readonly string[]): TriviaRound {
  return { round: 1, promptId: promptFor(seed, "trivia", 1, ids), answers: {}, doneAt: null, together: 0, right: [0, 0] };
}

/** Record one Partner's answer. Null if the round is unplayable or they already answered. */
export function answer<A, R extends Round<A>>(r: R, slot: Slot, a: A, now: number): R | null {
  if (!r.promptId || r.answers[slot]) return null;
  const next = { ...r, answers: { ...r.answers, [slot]: { ...a, at: now } } };
  if (next.answers[other(slot)]) {
    next.doneAt = now;
    next.together = r.together + 1;
  }
  return next;
}

export function answerTrivia(r: TriviaRound, slot: Slot, pick: TriviaPick, now: number): TriviaRound | null {
  const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= 3;
  if (!ok(pick.self) || !ok(pick.guess)) return null;
  const next = answer<TriviaPick, TriviaRound>(r, slot, { self: pick.self, guess: pick.guess }, now);
  if (!next || next.doneAt === null) return next;
  const a = next.answers[0]!;
  const b = next.answers[1]!;
  next.right = [r.right[0] + (a.guess === b.self ? 1 : 0), r.right[1] + (b.guess === a.self ? 1 : 0)];
  return next;
}

/**
 * Start round `round + 1`. Idempotent: if the other Partner already started it, nothing changes and it
 * still succeeds. Fails if `round` is not the current, finished round.
 */
export function nextRound<R extends Round<unknown>>(r: R, round: number, seed: number, game: ArcadeGameType, ids: readonly string[]): R | "same" | null {
  if (round === r.round - 1) return "same";
  if (round !== r.round || r.doneAt === null) return null;
  return { ...r, round: r.round + 1, promptId: promptFor(seed, game, r.round + 1, ids), answers: {}, doneAt: null };
}

function base(r: Round<unknown>, slot: Slot) {
  const status: ArcadeStatus = r.doneAt !== null ? "done" : r.answers[slot] ? "waiting" : "your_turn";
  const times = [r.answers[0]?.at, r.answers[1]?.at].filter((x): x is number => x !== undefined);
  return {
    round: r.round,
    promptId: r.promptId,
    status,
    theyPlayed: !!r.answers[other(slot)],
    lastPlayed: times.length ? Math.max(...times) : null,
    doneAt: r.doneAt,
    together: r.together,
  };
}

export function huntView(r: HuntRound, slot: Slot): HuntGame {
  const b = base(r, slot);
  return { type: "hunt", ...b, mine: r.answers[slot]?.blobId ?? null, theirs: b.status === "done" ? (r.answers[other(slot)]?.blobId ?? null) : null };
}

export function triviaView(r: TriviaRound, slot: Slot): TriviaGame {
  const b = base(r, slot);
  const pick = (s: Slot): TriviaPick | null => {
    const a = r.answers[s];
    return a ? { self: a.self, guess: a.guess } : null;
  };
  return {
    type: "trivia",
    ...b,
    mine: pick(slot),
    theirs: b.status === "done" ? pick(other(slot)) : null,
    iGotRight: r.right[slot],
    theyGotRight: r.right[other(slot)],
  };
}
