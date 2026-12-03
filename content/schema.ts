import { z } from "zod";

export const TOKENS = ["partner", "me", "companion", "companionName"] as const;
export const COMPANIONS = ["cat", "dog", "baby", "plant"] as const;

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "ids are kebab-case");
const flag = z.string().regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/, "flags are lowercase, dot or dash separated");
const tone = z.enum(["sweet", "playful"]);
const relationship = z.enum(["couple", "friends"]);
const text = z.string().trim().min(1);

/** Lines that cannot be shared across Companion kinds. Missing kinds fall back to `text`. */
const variants = z.partialRecord(z.enum(COMPANIONS), text).optional();

export const Requires = z
  .object({ all: z.array(flag).optional(), any: z.array(flag).optional(), none: z.array(flag).optional() })
  .strict();

export const Effects = z
  .object({
    bond: z.number().int(),
    setFlags: z.array(flag).optional(),
    clearFlags: z.array(flag).optional(),
  })
  .strict();

export const Option = z.object({ label: text, effects: Effects }).strict();

export const Tile = z
  .object({
    id,
    kind: z.enum(["choice", "moment", "milestone", "companion"]),
    tone,
    relationship,
    text,
    variants,
    options: z.array(Option).min(2).max(3).optional(),
    requires: Requires.optional(),
    weight: z.number().positive(),
  })
  .strict()
  .refine((t) => (t.kind === "choice") === (t.options !== undefined), {
    message: "choice tiles need 2 to 3 options; other kinds have none",
    path: ["options"],
  });

export const Ending = z
  .object({
    id,
    relationship,
    title: text,
    text,
    requires: Requires.optional(),
    bond: z.object({ min: z.number().int().optional(), max: z.number().int().optional() }).strict().optional(),
  })
  .strict();

export const CompanionBeat = z.object({ stage: z.number().int().min(0), text, variants }).strict();

export const DailyPrompt = z
  .object({
    id,
    type: z.enum(["photo", "this-or-that", "line", "song", "doodle"]),
    tone,
    relationship,
    text,
    choices: z.tuple([text, text]).optional(),
  })
  .strict()
  .refine((d) => (d.type === "this-or-that") === (d.choices !== undefined), {
    message: "this-or-that prompts need exactly two choices; other types have none",
    path: ["choices"],
  });

/** Moment Hunter: a gentle photo prompt both Partners answer with a picture. */
export const HuntPrompt = z.object({ id, text }).strict();

/**
 * Couple's Trivia: one question, four answers. Each Partner picks their own answer and guesses the
 * other's. Written so it reads about either Partner ("Best way to unwind after a long day").
 */
export const TriviaQuestion = z.object({ id, text, options: z.tuple([text, text, text, text]) }).strict();

/** A line for an Arcade Game: a Question Swap prompt, or an object idea for Three-Clue. Tags are not used yet. */
export const GamePrompt = z.object({ id, text, tags: z.array(z.enum(["light", "deep"])).optional() }).strict();

export const Pack = z
  .object({
    id,
    version: z.number().int().positive(),
    language: z.string().min(2),
    relationship,
    tiles: z.array(Tile),
    endings: z.array(Ending).min(1),
    companionBeats: z.array(CompanionBeat).min(2),
    daily: z.array(DailyPrompt),
    hunts: z.array(HuntPrompt).default([]),
    trivia: z.array(TriviaQuestion).default([]),
    swaps: z.array(GamePrompt).default([]),
    clueIdeas: z.array(GamePrompt).default([]),
  })
  .strict();

export type Pack = z.infer<typeof Pack>;
export type Tile = z.infer<typeof Tile>;
export type Ending = z.infer<typeof Ending>;
export type CompanionBeat = z.infer<typeof CompanionBeat>;
export type DailyPrompt = z.infer<typeof DailyPrompt>;
export type HuntPrompt = z.infer<typeof HuntPrompt>;
export type TriviaQuestion = z.infer<typeof TriviaQuestion>;
export type GamePrompt = z.infer<typeof GamePrompt>;
export type Token = (typeof TOKENS)[number];
