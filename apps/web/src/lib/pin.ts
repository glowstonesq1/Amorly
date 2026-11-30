/** App PIN: 4 digits, stored only as a salted SHA-256 in IndexedDB. A local screen lock, not encryption. */
function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newSalt(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return hex(a.buffer);
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  return hex(await crypto.subtle.digest("SHA-256", data));
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}
