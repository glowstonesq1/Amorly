import { DurableObject } from "cloudflare:workers";
import type { PartnerIndex } from "@amorly/engine";
import type { AppEnv } from "./env";
import { randomInt, sha256Hex } from "./util";

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_TTL_MS = 10 * 60 * 1000;

export function newCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

export const formatCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

/** Upper-case, strip dash and spaces. Returns null unless it is exactly 8 chars of the alphabet. */
export function normaliseCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 32) return null;
  const c = input.toUpperCase().replace(/[\s-]/g, "");
  if (c.length !== 8) return null;
  for (const ch of c) if (!CODE_ALPHABET.includes(ch)) return null;
  return c;
}

export const hashCode = (normalised: string) => sha256Hex(`amorly-pairing:${normalised}`);

export interface PairingRecord {
  spaceId: string;
  slot: PartnerIndex;
  /** "join" fills an empty slot; "rebind" replaces the Device of a joined slot (Re-invite). */
  kind: "join" | "rebind";
  expiresAt: number;
}

export function pairingStub(env: AppEnv, codeHash: string) {
  return env.PAIRING.get(env.PAIRING.idFromName(codeHash));
}

/**
 * One instance per Pairing Code, addressed by SHA-256 of the code, so the code itself is never stored.
 * Single-threaded, so redeem() is atomic: of two simultaneous redemptions exactly one gets the record.
 */
export class PairingCodeDO extends DurableObject<AppEnv> {
  async create(rec: Omit<PairingRecord, "expiresAt">, ttlMs: number = CODE_TTL_MS): Promise<number> {
    const expiresAt = Date.now() + ttlMs;
    await this.ctx.storage.put("rec", { ...rec, expiresAt } satisfies PairingRecord);
    await this.ctx.storage.setAlarm(expiresAt);
    return expiresAt;
  }

  async redeem(): Promise<PairingRecord | null> {
    const rec = await this.ctx.storage.get<PairingRecord>("rec");
    if (!rec) return null;
    await this.ctx.storage.deleteAll();
    return rec.expiresAt > Date.now() ? rec : null;
  }

  /** Put a record back after a failed bind so the code stays usable until its original expiry. */
  async restore(rec: PairingRecord): Promise<void> {
    if (rec.expiresAt <= Date.now() || (await this.ctx.storage.get("rec"))) return;
    await this.ctx.storage.put("rec", rec);
    await this.ctx.storage.setAlarm(rec.expiresAt);
  }

  async revoke(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
