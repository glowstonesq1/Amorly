import { en } from "./en";

export type Key = keyof typeof en;
type Params = Record<string, string | number>;

// Add another language by dropping a flat map next to en.ts (hi.ts, hinglish.ts) and registering it here.
// Missing keys fall back to English, so a partial translation never shows a raw key.
const catalogs: Record<string, Partial<Record<Key, string>>> = { en };
let active: Partial<Record<Key, string>> = en;

export function setLocale(code: string): void {
  active = catalogs[code.split("-")[0] ?? "en"] ?? en;
}

export function t(key: Key, params?: Params): string {
  const raw = active[key] ?? en[key];
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}
