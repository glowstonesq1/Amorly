// Web Push with VAPID and NO payload: an empty body, so no content can ever leak
// onto a lock screen or into a push service. The service worker shows a fixed text.
import type { AppEnv } from "./env";
import { fromBase64Url, toBase64Url } from "./util";

const TTL_SECONDS = 24 * 60 * 60;
const JWT_LIFETIME_S = 12 * 60 * 60;

const ALLOWED_HOSTS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

export interface StoredSubscription {
  endpoint: string;
}

/** Accepts a PushSubscriptionJSON; keeps only the endpoint (no keys are needed without a payload). */
export function parseSubscription(v: unknown): StoredSubscription | null {
  if (typeof v !== "object" || v === null) return null;
  const endpoint = (v as { endpoint?: unknown }).endpoint;
  if (typeof endpoint !== "string" || endpoint.length > 600) return null;
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return null;
  }
  const host = u.hostname;
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (!ALLOWED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  return { endpoint: u.toString() };
}

async function signingKey(env: AppEnv): Promise<CryptoKey> {
  const pub = fromBase64Url(env.VAPID_PUBLIC_KEY);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY must be a raw uncompressed P-256 point");
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    d: env.VAPID_PRIVATE_KEY,
    x: toBase64Url(pub.slice(1, 33)),
    y: toBase64Url(pub.slice(33, 65)),
    ext: true,
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

export async function vapidJwt(env: AppEnv, audience: string, nowMs: number): Promise<string> {
  const enc = new TextEncoder();
  const header = toBase64Url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = toBase64Url(
    enc.encode(JSON.stringify({ aud: audience, exp: Math.floor(nowMs / 1000) + JWT_LIFETIME_S, sub: env.VAPID_SUBJECT })),
  );
  const input = `${header}.${claims}`;
  // WebCrypto ECDSA returns raw r||s, which is exactly what JWS ES256 wants.
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await signingKey(env), enc.encode(input));
  return `${input}.${toBase64Url(sig)}`;
}

export type PushResult = "sent" | "gone" | "failed";

/** Send one empty push. "gone" means the subscription is dead (404/410) and must be removed. */
export async function sendPush(env: AppEnv, sub: StoredSubscription): Promise<PushResult> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return "failed";
  try {
    const jwt = await vapidJwt(env, new URL(sub.endpoint).origin, Date.now());
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        TTL: String(TTL_SECONDS),
        Urgency: "normal",
        Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
      },
    });
    await res.body?.cancel();
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
