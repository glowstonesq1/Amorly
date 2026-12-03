// Zod schemas for the Arcade Game intents. The Worker parses with these; the types themselves live in the
// engine and the schemas are checked against them (`satisfies z.ZodType<...>`), so there is one source of
// truth and a mismatch fails the typecheck. Imported only by the Worker (`@amorly/protocol/games`):
// the web app uses the types, which cost nothing in its bundle.
import { z } from "zod";
import type { GameMove, GameStart } from "@amorly/engine";

/** Same cleaning as the Worker's cleanText: drop control characters, trim, then check the length. */
const line = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((s) => s.replace(/\p{C}/gu, "").trim())
    .pipe(z.string().min(1).max(max));

export const LIMITS = { answer: 280, clue: 80, guess: 80, note: 140, sentence: 200, prediction: 280 } as const;
const promptId = z.string().regex(/^[a-z0-9-]{1,48}$/);
const gameId = z.string().regex(/^[0-9a-f]{16}$/);

export const GameStartSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("question_swap"), promptId, answer: line(LIMITS.answer).optional() }),
  z.object({ type: z.literal("three_clue"), clues: z.tuple([line(LIMITS.clue), line(LIMITS.clue), line(LIMITS.clue)]) }),
  z.object({ type: z.literal("story"), sentence: line(LIMITS.sentence) }),
  z.object({ type: z.literal("envelope"), prediction: line(LIMITS.prediction), targetDate: z.iso.date() }),
]) satisfies z.ZodType<GameStart>;

export const GameMoveSchema = z.discriminatedUnion("move", [
  z.object({ move: z.literal("answer"), text: line(LIMITS.answer) }),
  z.object({ move: z.literal("guess"), text: line(LIMITS.guess) }),
  z.object({ move: z.literal("judge"), gotIt: z.boolean(), note: line(LIMITS.note).optional() }),
  z.object({ move: z.literal("add"), sentence: line(LIMITS.sentence) }),
  z.object({ move: z.literal("came_true"), value: z.boolean() }),
]) satisfies z.ZodType<GameMove>;

const intentId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

export const GameIntentSchema = z.discriminatedUnion("type", [
  z.object({ id: intentId, type: z.literal("GAME_START"), game: GameStartSchema }),
  z.object({ id: intentId, type: z.literal("GAME_MOVE"), game: gameId, move: GameMoveSchema }),
  z.object({ id: intentId, type: z.literal("GAME_PUT_AWAY"), game: gameId }),
]);
export type GameIntent = z.infer<typeof GameIntentSchema>;
