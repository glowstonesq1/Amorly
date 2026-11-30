/** Pairing Code helpers. The server alphabet leaves out 0 O 1 I, so anyone typing those has made a slip. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;

/** Uppercase, drop everything that is not a letter or digit, keep at most 8 characters. */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_LENGTH);
}

/** "abcdefgh" -> "ABCD-EFGH". Safe to call on every keystroke. */
export function formatCode(input: string): string {
  const raw = normalizeCode(input);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

export function isCompleteCode(input: string): boolean {
  const raw = normalizeCode(input);
  return raw.length === CODE_LENGTH && [...raw].every((c) => ALPHABET.includes(c));
}

/** Countdown text "9:41" for a remaining time in ms. Never negative. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
