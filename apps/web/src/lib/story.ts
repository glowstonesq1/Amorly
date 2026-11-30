import type { PartnerIndex } from "@amorly/engine";
import type { ContentBlob, SpaceView, StoryItem } from "@amorly/protocol";
import { beatForStage, endingById, render, tileById } from "@/content";
import { COMPANION_NOUN } from "@/content";
import { t } from "@/i18n";
import { ctxFor } from "@/lib/view";

export type StoryLine = {
  seq: number;
  at: number;
  who: PartnerIndex | null;
  type: "choice" | "moment" | "milestone" | "companion" | "rest" | "finish" | "ending";
  /** Main sentence, already rendered from the pack with the right names. */
  text: string;
  /** Choice tiles: the option that was picked. */
  picked?: string;
  /** Ending title. */
  title?: string;
  answers?: Partial<Record<PartnerIndex, ContentBlob>>;
};

/** Story Entries become readable lines: pack text plus names. Personal answers stay attached as blobs. */
export function storyLines(view: SpaceView): StoryLine[] {
  const fm = t("who.you");
  const fp = t("who.partner");
  return view.story.map((item: StoryItem): StoryLine => {
    const base = { seq: item.seq, at: item.at, who: item.partner };
    const ctx = ctxFor(view, item.partner, fm, fp);
    switch (item.kind) {
      case "tile": {
        const tile = tileById(item.tileId);
        if (!tile) return { ...base, type: "milestone", text: t("story.vanished") };
        const text = render(tile, ctx);
        if (tile.kind === "choice") {
          const opt = item.option !== null ? tile.options?.[item.option] : undefined;
          return { ...base, type: "choice", text, ...(opt ? { picked: render({ text: opt.label }, ctx) } : {}) };
        }
        if (tile.kind === "moment") return { ...base, type: "moment", text, ...(item.answers ? { answers: item.answers } : {}) };
        return { ...base, type: tile.kind === "companion" ? "companion" : "milestone", text };
      }
      case "companion": {
        const c = ctxFor(view, null, fm, fp);
        if (item.stage === 0) {
          return { ...base, type: "companion", text: c.companionName ? t("story.arrivedNamed", { name: c.companionName }) : t("story.arrived", { noun: COMPANION_NOUN[view.companionKind] }) };
        }
        const beat = beatForStage(item.stage);
        return { ...base, type: "companion", text: beat ? render(beat, c) : t("story.companionBeat", { name: c.companionName ?? COMPANION_NOUN[view.companionKind] }) };
      }
      case "rest":
        return { ...base, type: "rest", text: t("story.rest", { n: item.pos + 1 }) };
      case "finish": {
        const name = ctx.me;
        return { ...base, type: "finish", text: t("story.finish", { name }) };
      }
      case "ending": {
        const e = endingById(item.endingId);
        const c = ctxFor(view, null, fm, fp);
        return { ...base, type: "ending", text: e ? render(e, c) : t("story.endingFallback"), title: e?.title ?? t("story.ending") };
      }
    }
  });
}
