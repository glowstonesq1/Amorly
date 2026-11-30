import type { CompanionKind, PartnerIndex } from "@amorly/engine";
import type { SpaceView } from "@amorly/protocol";
import type { RenderContext } from "@/content";

export const other = (p: PartnerIndex): PartnerIndex => (p === 0 ? 1 : 0);

export function nameOf(view: SpaceView, p: PartnerIndex, fallback: string): string {
  return view.partners[p].name?.trim() || fallback;
}

/** Render context read from one Partner's point of view (default: the viewer). */
export function ctxFor(view: SpaceView, as: PartnerIndex | null, fallbackMe: string, fallbackPartner: string): RenderContext {
  const who: PartnerIndex = as ?? view.me;
  return {
    me: nameOf(view, who, who === view.me ? fallbackMe : fallbackPartner),
    partner: nameOf(view, other(who), who === view.me ? fallbackPartner : fallbackMe),
    companionKind: view.companionKind as CompanionKind,
    companionName: view.companionName,
  };
}

export const isReadOnly = (view: SpaceView) => view.status === "grace";
