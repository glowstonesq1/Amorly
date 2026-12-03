// Arcade Games, pure. A Game is one play of one game type between the two Partners: it starts, takes
// turns, and is completed or put away. Nothing here reads a clock or storage: the Space DO (and the
// web mock) pass `now` and persist the result. Every rule about whose turn it is and what each Partner
// may see lives here, so the server enforces it and the mock behaves the same.
// See docs/arcade-games.md for the state machines and invariants.
import { addDays, calendarDate, instantAt } from "./day";
import type { PartnerIndex } from "./types";

type Slot = PartnerIndex;
const other = (s: Slot): Slot => (s === 0 ? 1 : 0);

export const GAME_TYPES = ["question_swap", "three_clue", "story", "envelope"] as const;
export type GameType = (typeof GAME_TYPES)[number];
export type GameStatus = "active" | "completed" | "abandoned";
/** Whose move a Game is waiting for. "either": whoever gets there first. null: nobody (finished). */
export type Turn = Slot | "either" | null;

export const MAX_ACTIVE_GAMES = 12;
export const STORY_LENGTH = 12;
/** Envelopes open at this hour on their date, in the receiver's timezone (not midnight: no 00:00 pings). */
export const ENVELOPE_HOUR = 8;
export const ENVELOPE_MAX_DAYS = 365;

// ---------- what a Partner sends ----------

export type GameStart =
  | { type: "question_swap"; promptId: string; answer?: string }
  | { type: "three_clue"; clues: [string, string, string] }
  | { type: "story"; sentence: string }
  | { type: "envelope"; prediction: string; targetDate: string };

export type GameMove =
  | { move: "answer"; text: string } // question_swap
  | { move: "guess"; text: string } // three_clue, by the guesser
  | { move: "judge"; gotIt: boolean; note?: string } // three_clue, by the clue giver
  | { move: "add"; sentence: string } // story
  | { move: "came_true"; value: boolean }; // envelope, by the receiver once it has opened

// ---------- what is stored ----------

/**
 * Personal text a Partner wrote (ADR 0004). An alias today, so phase-2 encryption has one type to find;
 * every field typed with it must become ciphertext.
 */
export type Personal<T = string> = T;

export type GameState =
  | { type: "question_swap"; promptId: string; answers: [Personal | null, Personal | null] }
  | { type: "three_clue"; clues: [Personal, Personal, Personal]; guess: Personal | null; gotIt: boolean | null; note: Personal | null }
  | { type: "story"; sentences: { by: Slot; text: Personal }[] }
  | { type: "envelope"; prediction: Personal; targetDate: string; revealAt: number; receiverTzSnapshot: string; cameTrue: boolean | null };

export interface Game {
  id: string;
  status: GameStatus;
  createdBy: Slot;
  createdAt: number;
  updatedAt: number;
  /** Set when the other Partner has made any move; until then the creator may put the Game away. */
  answered: boolean;
  state: GameState;
}

export type GameError = "bad_request" | "not_your_turn";
export type GameResult = { ok: true; game: Game } | { ok: false; error: GameError };
const err = (error: GameError): GameResult => ({ ok: false, error });

export interface StartContext {
  id: string;
  now: number;
  /** The receiving Partner's current IANA timezone (Envelope snapshots it). */
  receiverTz: string;
  /** Whether a Question Swap prompt id exists in the content pack. */
  isPrompt: (id: string) => boolean;
}

// ---------- rules ----------

/** Whose move it is. Derived from state, never stored as the source of truth. */
export function turnOf(g: Game): Turn {
  if (g.status !== "active") return null;
  const s = g.state;
  const a = g.createdBy;
  switch (s.type) {
    case "question_swap": {
      const [x, y] = s.answers;
      if (x === null && y === null) return "either";
      return x === null ? 0 : 1;
    }
    case "three_clue":
      return s.guess === null ? other(a) : a;
    case "story": {
      const last = s.sentences[s.sentences.length - 1];
      return last ? other(last.by) : "either";
    }
    case "envelope":
      return other(a);
  }
}

/** The earliest and latest target date for an Envelope, judged in the receiver's own calendar. */
export function envelopeRange(now: number, receiverTz: string): { min: string; max: string } {
  const today = calendarDate(now, receiverTz);
  return { min: addDays(today, 1), max: addDays(today, ENVELOPE_MAX_DAYS) };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function startGame(start: GameStart, by: Slot, ctx: StartContext): GameResult {
  const base = { id: ctx.id, status: "active" as const, createdBy: by, createdAt: ctx.now, updatedAt: ctx.now, answered: false };
  switch (start.type) {
    case "question_swap": {
      if (!ctx.isPrompt(start.promptId)) return err("bad_request");
      const answers: [string | null, string | null] = [null, null];
      if (start.answer !== undefined) answers[by] = start.answer;
      return { ok: true, game: { ...base, state: { type: "question_swap", promptId: start.promptId, answers } } };
    }
    case "three_clue":
      return { ok: true, game: { ...base, state: { type: "three_clue", clues: start.clues, guess: null, gotIt: null, note: null } } };
    case "story":
      return { ok: true, game: { ...base, state: { type: "story", sentences: [{ by, text: start.sentence }] } } };
    case "envelope": {
      // Invariant I-tz: the reveal instant is fixed here, from the receiver's timezone as it is now.
      const { min, max } = envelopeRange(ctx.now, ctx.receiverTz);
      if (!DATE.test(start.targetDate) || start.targetDate < min || start.targetDate > max) return err("bad_request");
      if (Number.isNaN(Date.parse(`${start.targetDate}T00:00:00Z`)) || addDays(start.targetDate, 0) !== start.targetDate) return err("bad_request"); // no 30 Feb
      const revealAt = instantAt(start.targetDate, ENVELOPE_HOUR, ctx.receiverTz);
      return {
        ok: true,
        game: {
          ...base,
          state: { type: "envelope", prediction: start.prediction, targetDate: start.targetDate, revealAt, receiverTzSnapshot: ctx.receiverTz, cameTrue: null },
        },
      };
    }
  }
}

/** Apply one move by `by`. Checks turn ownership first (invariant I-turn), then that the move fits the game. */
export function moveGame(g: Game, by: Slot, move: GameMove, now: number): GameResult {
  if (g.status !== "active") return err("bad_request");
  const turn = turnOf(g);
  if (turn !== "either" && turn !== by) return err("not_your_turn");
  const s = g.state;
  const done = (state: GameState, complete: boolean): GameResult => ({
    ok: true,
    game: { ...g, state, updatedAt: now, answered: g.answered || by !== g.createdBy, status: complete ? "completed" : "active" },
  });

  switch (s.type) {
    case "question_swap": {
      if (move.move !== "answer" || s.answers[by] !== null) return err("bad_request");
      const answers: [string | null, string | null] = [...s.answers];
      answers[by] = move.text;
      return done({ ...s, answers }, answers[0] !== null && answers[1] !== null);
    }
    case "three_clue": {
      if (s.guess === null) {
        if (move.move !== "guess") return err("bad_request");
        return done({ ...s, guess: move.text }, false);
      }
      if (move.move !== "judge") return err("bad_request");
      return done({ ...s, gotIt: move.gotIt, note: move.note ?? null }, true);
    }
    case "story": {
      if (move.move !== "add") return err("bad_request");
      const sentences = [...s.sentences, { by, text: move.sentence }];
      return done({ ...s, sentences }, sentences.length >= STORY_LENGTH);
    }
    case "envelope": {
      if (move.move !== "came_true") return err("bad_request");
      if (now < s.revealAt) return err("bad_request"); // still sealed
      return done({ ...s, cameTrue: move.value }, true);
    }
  }
}

/**
 * Put a Game away by choice: only its creator, and only before the other Partner has played. An opened
 * Envelope counts as played: the receiver may already have read it.
 */
export function putAwayGame(g: Game, by: Slot, now: number): GameResult {
  if (g.status !== "active" || g.createdBy !== by || g.answered) return err("bad_request");
  if (g.state.type === "envelope" && now >= g.state.revealAt) return err("bad_request");
  return { ok: true, game: { ...g, status: "abandoned", updatedAt: now } };
}

/** When a sealed Envelope opens and the server should tell the receiver, or null. */
export function wakeAt(g: Game): number | null {
  return g.status === "active" && g.state.type === "envelope" ? g.state.revealAt : null;
}

// ---------- what each Partner sees ----------

type Rel = "me" | "them";
interface GameViewBase {
  id: string;
  status: GameStatus;
  /** From the viewer's side. */
  turn: Rel | "either" | null;
  startedBy: Rel;
  /** I started it and they haven't played yet, so I may put it away. */
  canPutAway: boolean;
  createdAt: number;
  updatedAt: number;
}

export type GameView = GameViewBase &
  (
    | {
        type: "question_swap";
        promptId: string;
        mine: string | null;
        /** null until I have answered, even if they have (invariant I-hidden). */
        theirs: string | null;
        theyAnswered: boolean;
      }
    | { type: "three_clue"; clues: [string, string, string]; guess: string | null; gotIt: boolean | null; note: string | null }
    | { type: "story"; sentences: { by: Rel; text: string }[]; target: number }
    | {
        type: "envelope";
        /** null for the receiver while sealed (invariant I-hidden). The writer always sees their own. */
        prediction: string | null;
        sealed: boolean;
        targetDate: string;
        revealAt: number;
        receiverTz: string;
        cameTrue: boolean | null;
      }
  );

export function gameView(g: Game, viewer: Slot, now: number): GameView {
  const rel = (s: Slot): Rel => (s === viewer ? "me" : "them");
  const t = turnOf(g);
  const s0 = g.state;
  const base: GameViewBase = {
    id: g.id,
    status: g.status,
    turn: t === null || t === "either" ? t : rel(t),
    startedBy: rel(g.createdBy),
    canPutAway: g.status === "active" && g.createdBy === viewer && !g.answered && !(s0.type === "envelope" && now >= s0.revealAt),
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
  };
  const s = g.state;
  switch (s.type) {
    case "question_swap": {
      const mine = s.answers[viewer];
      const theirs = s.answers[other(viewer)];
      return { ...base, type: s.type, promptId: s.promptId, mine, theirs: mine !== null ? theirs : null, theyAnswered: theirs !== null };
    }
    case "three_clue":
      return { ...base, type: s.type, clues: s.clues, guess: s.guess, gotIt: s.gotIt, note: s.note };
    case "story":
      return { ...base, type: s.type, sentences: s.sentences.map((x) => ({ by: rel(x.by), text: x.text })), target: STORY_LENGTH };
    case "envelope": {
      const sealed = now < s.revealAt;
      const canRead = g.createdBy === viewer || !sealed;
      return {
        ...base,
        type: s.type,
        prediction: canRead ? s.prediction : null,
        sealed,
        targetDate: s.targetDate,
        revealAt: s.revealAt,
        receiverTz: s.receiverTzSnapshot,
        cameTrue: s.cameTrue,
      };
    }
  }
}

export interface GamesView {
  /** Active Games, most recently moved first. */
  active: GameView[];
  /** Completed Games, newest first (put-away Games are not shown). */
  past: GameView[];
}
