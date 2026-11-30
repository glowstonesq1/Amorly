// The one place that decides which content pack the Worker ships with.
// Currently the reviewed pack couple-v1.json.
import { loadPack, roadContent } from "@amorly/content";
import raw from "../../../content/packs/couple-v1.json";

export const pack = loadPack(raw);
export const content = roadContent(pack);
export const packRef = `${pack.id}@${pack.version}`;
