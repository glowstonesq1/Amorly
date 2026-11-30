import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The one place that decides which content pack the app ships: couple-v1 when it exists, else the sample. */
export function packPath(): string {
  const dir = fileURLToPath(new URL("../../content/packs/", import.meta.url));
  const v1 = `${dir}couple-v1.json`;
  return existsSync(v1) ? v1 : `${dir}couple-sample.json`;
}
