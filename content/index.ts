import type { CompanionKind, RoadContent } from "@amorly/engine";
import { Pack, TOKENS, type Token } from "./schema";

export { Pack, type CompanionBeat, type DailyPrompt, type Ending, type GamePrompt, type HuntPrompt, type Tile, type TriviaQuestion } from "./schema";
export { lintPack, type Issue } from "./lint-rules";

/** Parse and validate a pack. Throws a ZodError listing every problem. */
export function loadPack(json: unknown): Pack {
  return Pack.parse(json);
}

/** The mechanics the engine needs. Structural: pack tiles already satisfy RoadTile. */
export function roadContent(pack: Pack): RoadContent {
  return {
    tiles: pack.tiles,
    endings: pack.endings,
    companionStages: Math.max(...pack.companionBeats.map((b) => b.stage)),
  };
}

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

/** Pick the Companion variant if there is one, then fill tokens. Unknown tokens are left visible so lint can catch them. */
export function render(
  line: { text: string; variants?: Partial<Record<CompanionKind, string>> },
  ctx: RenderContext,
): string {
  const source = line.variants?.[ctx.companionKind] ?? line.text;
  const values: Record<Token, string> = {
    me: ctx.me,
    partner: ctx.partner,
    companion: COMPANION_NOUN[ctx.companionKind],
    companionName: ctx.companionName ?? `your ${COMPANION_NOUN[ctx.companionKind]}`,
  };
  return source.replace(/\{(\w+)\}/g, (m, key: string) =>
    (TOKENS as readonly string[]).includes(key) ? values[key as Token] : m,
  );
}
