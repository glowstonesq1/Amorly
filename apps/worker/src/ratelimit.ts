import { DurableObject } from "cloudflare:workers";
import type { AppEnv } from "./env";
import { sha256Hex } from "./util";

/** Sliding-window log, one instance per (kind, hashed IP). Holds at most `limit` timestamps. */
export class RateLimitDO extends DurableObject<AppEnv> {
  async hit(limit: number, windowMs: number): Promise<{ ok: boolean; retryAfterSec: number }> {
    const now = Date.now();
    const log = ((await this.ctx.storage.get<number[]>("log")) ?? []).filter((t) => t > now - windowMs);
    let ok = true;
    let retryAfterSec = 0;
    if (log.length >= limit) {
      ok = false;
      retryAfterSec = Math.max(1, Math.ceil((log[0]! + windowMs - now) / 1000));
    } else {
      log.push(now);
    }
    await this.ctx.storage.put("log", log);
    await this.ctx.storage.setAlarm(log[0]! + windowMs + 1000);
    return { ok, retryAfterSec };
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export const LIMITS = {
  create: { limit: 5, windowMs: 60 * 60 * 1000 },
  pair: { limit: 10, windowMs: 10 * 60 * 1000 },
} as const;

/** IP -> daily-salted hash. The raw IP is never stored or logged. */
export async function ipHash(env: AppEnv, request: Request): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const day = new Date().toISOString().slice(0, 10);
  return sha256Hex(`amorly-ip:${day}:${env.RATE_SALT ?? ""}:${ip}`);
}

export async function checkLimit(
  env: AppEnv,
  request: Request,
  kind: keyof typeof LIMITS,
): Promise<{ ok: boolean; retryAfterSec: number }> {
  const h = await ipHash(env, request);
  const stub = env.RATELIMIT.get(env.RATELIMIT.idFromName(`${kind}:${h}`));
  const { limit, windowMs } = LIMITS[kind];
  return stub.hit(limit, windowMs);
}
