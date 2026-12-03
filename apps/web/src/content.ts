// The only module that knows which content pack ships. `@pack` is aliased in vite.config.ts
// (couple-v1.json when it exists, otherwise couple-sample.json), so swapping packs is a file change.
//
// `render` is mirrored from @amorly/content on purpose: that package's entry also pulls in zod
// (pack validation), which is ~50 KB gzip the browser never needs. A test keeps the two identical.
import raw from "@pack";
import type { CompanionKind, RoadContent } from "@amorly/engine";
import type { CompanionBeat, DailyPrompt, Ending, GamePrompt, HuntPrompt, Pack, Tile, TriviaQuestion } from "@amorly/content";

export type { CompanionBeat, DailyPrompt, Ending, GamePrompt, HuntPrompt, Pack, Tile, TriviaQuestion };

export const pack = raw as Pack;
export const packRef = `${pack.id}@${pack.version}`;

export const COMPANION_NOUN: Record<CompanionKind, string> = {
  cat: "cat",
  dog: "puppy",
  baby: "baby",
  plant: "seedling",
};

export interface RenderContext {
  me: string;
  partner: string;
  companionKind: CompanionKind;
  companionName: string | null;
}

const TOKEN_NAMES = ["partner", "me", "companion", "companionName"];

export function render(
  line: { text: string; variants?: Partial<Record<CompanionKind, string>> },
  ctx: RenderContext,
): string {
  const source = line.variants?.[ctx.companionKind] ?? line.text;
  const values: Record<string, string> = {
    me: ctx.me,
    partner: ctx.partner,
    companion: COMPANION_NOUN[ctx.companionKind],
    companionName: ctx.companionName ?? `your ${COMPANION_NOUN[ctx.companionKind]}`,
  };
  return source.replace(/\{(\w+)\}/g, (m, key: string) => (TOKEN_NAMES.includes(key) ? (values[key] as string) : m));
}

export const roadContent: RoadContent = {
  tiles: pack.tiles,
  endings: pack.endings,
  companionStages: Math.max(...pack.companionBeats.map((b) => b.stage)),
};

const tilesById = new Map(pack.tiles.map((t) => [t.id, t]));
const endingsById = new Map(pack.endings.map((e) => [e.id, e]));
const promptsById = new Map(pack.daily.map((d) => [d.id, d]));

export const tileById = (id: string): Tile | undefined => tilesById.get(id);
export const endingById = (id: string): Ending | undefined => endingsById.get(id);
export const promptById = (id: string): DailyPrompt | undefined => promptsById.get(id);
export const huntIds = (pack.hunts ?? []).map((h) => h.id);
export const triviaIds = (pack.trivia ?? []).map((q) => q.id);
export const huntById = (id: string): HuntPrompt | undefined => pack.hunts?.find((h) => h.id === id);
export const triviaById = (id: string): TriviaQuestion | undefined => pack.trivia?.find((q) => q.id === id);
export const swapPrompts: readonly GamePrompt[] = pack.swaps ?? [];
export const swapIds = swapPrompts.map((p) => p.id);
export const swapById = (id: string): GamePrompt | undefined => swapPrompts.find((p) => p.id === id);
export const clueIdeas: readonly GamePrompt[] = pack.clueIdeas ?? [];

/** The beat for a Companion stage; later stages fall back to the highest one the pack has. */
export function beatForStage(stage: number): CompanionBeat | undefined {
  const exact = pack.companionBeats.find((b) => b.stage === stage);
  if (exact) return exact;
  return [...pack.companionBeats].sort((a, b) => b.stage - a.stage)[0];
}

export function dailyPromptFor(tone: "sweet" | "playful", dayIndex: number): DailyPrompt | undefined {
  const pool = pack.daily.filter((d) => d.relationship === "couple" && (tone === "playful" || d.tone === "sweet"));
  return pool.length ? pool[((dayIndex % pool.length) + pool.length) % pool.length] : undefined;
}
