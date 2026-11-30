// Everything durable lives in IndexedDB (never localStorage, never in URLs). Every call is wrapped:
// private windows and blocked storage must degrade to "nothing remembered", not crash.
import { clear, del, get, set } from "idb-keyval";
import type { Credentials, Intent, SpaceView } from "@amorly/protocol";

export interface PinRecord {
  salt: string;
  hash: string;
}
export type ManifestChoice = "neutral" | "romantic";

async function safeGet<T>(key: string): Promise<T | undefined> {
  try {
    return await get<T>(key);
  } catch {
    return undefined;
  }
}
async function safeSet(key: string, value: unknown): Promise<void> {
  try {
    await set(key, value);
  } catch {
    /* storage unavailable */
  }
}
async function safeDel(key: string): Promise<void> {
  try {
    await del(key);
  } catch {
    /* storage unavailable */
  }
}

export const storage = {
  getCreds: () => safeGet<Credentials>("creds"),
  setCreds: (c: Credentials) => safeSet("creds", c),
  getView: () => safeGet<SpaceView>("view"),
  setView: (v: SpaceView) => safeSet("view", v),
  getQueue: async () => (await safeGet<Intent[]>("queue")) ?? [],
  setQueue: (q: Intent[]) => safeSet("queue", q),
  getPin: () => safeGet<PinRecord>("pin"),
  setPin: (p: PinRecord) => safeSet("pin", p),
  clearPin: () => safeDel("pin"),
  getManifest: async () => (await safeGet<ManifestChoice>("manifest")) ?? "neutral",
  setManifest: (m: ManifestChoice) => safeSet("manifest", m),
  /** Ending a Space or a closed Space: forget the Space, the queue and the cached view. The PIN and manifest choice stay with the Device. */
  async wipeSpace(): Promise<void> {
    await Promise.all([safeDel("creds"), safeDel("view"), safeDel("queue")]);
  },
  async wipeAll(): Promise<void> {
    try {
      await clear();
    } catch {
      /* storage unavailable */
    }
  },
};
