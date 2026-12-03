import type { ApiError, ApiErrorCode, CreateSpaceResponse, JoinResponse } from "@amorly/protocol";
import type { PartnerIndex } from "@amorly/engine";
import type { AppEnv } from "./env";
import { imageType } from "./image";
import { hashCode, normaliseCode, pairingStub } from "./pairing";
import { checkGlobalPair, checkLimit } from "./ratelimit";
import type { WsTicketResponse } from "./wire";
import { parseCreate, parseJoin } from "./validate";

export { PairingCodeDO } from "./pairing";
export { RateLimitDO } from "./ratelimit";
export { SpaceDO } from "./space";

const MAX_JSON_BYTES = 8 * 1024;
const MAX_BLOB_BYTES = 200 * 1024;

const STATUS: Partial<Record<ApiErrorCode, number>> = {
  unauthorized: 401,
  code_invalid: 400,
  rate_limited: 429,
  bad_request: 400,
  read_only: 403,
  not_ready: 409,
  not_your_turn: 409,
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

function error(code: ApiErrorCode, status?: number): Response {
  const body: ApiError = { ok: false, error: code };
  return json(body, status ?? STATUS[code] ?? 400);
}

const unauthorized = () => error("unauthorized", 401);

/** Read a request body up to `max` bytes; null if it is larger (never buffers more than max + one chunk). */
async function readLimited(request: Request, max: number): Promise<ArrayBuffer | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out.buffer;
}

async function readJson(request: Request): Promise<unknown | undefined> {
  const buf = await readLimited(request, MAX_JSON_BYTES);
  if (!buf) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return undefined;
  }
}

function parseCredentials(spaceId: string | undefined, token: string | undefined) {
  if (!spaceId || !token || !/^[0-9a-f]{64}$/.test(spaceId) || !/^[0-9a-f]{64}$/.test(token)) return null;
  return { spaceId, token };
}

/** Resolves the caller's Partner slot, or null. A missing Space and a wrong token are indistinguishable. */
async function authenticate(request: Request, env: AppEnv, fromQuery = false) {
  let raw: string | null;
  let ticket = false;
  if (fromQuery) {
    const q = new URL(request.url).searchParams;
    ticket = q.has("ticket");
    // `?auth=` (device token in the URL) is deprecated; prefer `?ticket=` from POST /api/space/ws-ticket.
    raw = ticket ? q.get("ticket") : q.get("auth");
  } else raw = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
  const [spaceId, token, extra] = (raw ?? "").split(".");
  const creds = extra === undefined ? parseCredentials(spaceId, token) : null;
  if (!creds) return null;
  try {
    const stub = env.SPACE.get(env.SPACE.idFromString(creds.spaceId));
    const slot = ticket ? await stub.redeemTicket(creds.token) : await stub.auth(creds.token);
    return slot === null ? null : { stub, slot: slot as PartnerIndex };
  } catch {
    return null;
  }
}

async function route(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;

  if (path === "/api/vapid" && method === "GET") {
    return json({ publicKey: env.VAPID_PUBLIC_KEY });
  }

  // ----- pairing -----
  if (path === "/api/spaces" && method === "POST") {
    const rl = await checkLimit(env, request, "create");
    if (!rl.ok) return json({ ok: false, error: "rate_limited" }, 429, { "retry-after": String(rl.retryAfterSec) });
    const req = parseCreate(await readJson(request));
    if (!req) return error("bad_request");
    const id = env.SPACE.newUniqueId();
    const stub = env.SPACE.get(id);
    const made = await stub.init(req);
    const body: CreateSpaceResponse = {
      spaceId: id.toString(),
      token: made.token,
      partner: 0,
      code: made.code,
      expiresAt: made.expiresAt,
    };
    return json(body, 201);
  }

  if (path === "/api/pair" && method === "POST") {
    const rl = await checkLimit(env, request, "pair");
    if (!rl.ok) return json({ ok: false, error: "rate_limited" }, 429, { "retry-after": String(rl.retryAfterSec) });
    const global = await checkGlobalPair(env);
    if (!global.ok) return json({ ok: false, error: "rate_limited" }, 429, { "retry-after": String(global.retryAfterSec) });
    const req = parseJoin(await readJson(request));
    if (!req) return error("bad_request");
    const code = normaliseCode(req.code);
    if (!code) return error("code_invalid");
    const rec = await pairingStub(env, await hashCode(code)).redeem();
    if (!rec) return error("code_invalid");
    let bound: Awaited<ReturnType<ReturnType<typeof env.SPACE.get>["bind"]>> = { ok: false };
    try {
      bound = await env.SPACE.get(env.SPACE.idFromString(rec.spaceId)).bind(rec.slot, rec.kind, req.displayName, req.tz, req.adult);
    } catch {
      /* treated as a failed bind */
    }
    if (!bound.ok) {
      // A failed bind must not burn the code (e.g. the other Device was seen recently): put it back.
      await pairingStub(env, await hashCode(code)).restore(rec).catch(() => {});
      return error("code_invalid");
    }
    const body: JoinResponse = { spaceId: rec.spaceId, token: bound.token, partner: bound.partner };
    return json(body, 201);
  }

  // ----- authenticated Space routes -----
  if (path.startsWith("/api/space")) {
    const isWs = path === "/api/space/ws";
    const auth = await authenticate(request, env, isWs);
    if (!auth) return unauthorized();
    const { stub, slot } = auth;

    if (isWs && method === "GET") {
      const fwd = new Request(new URL(url.origin + url.pathname), request);
      fwd.headers.set("x-amorly-slot", String(slot));
      return stub.fetch(fwd);
    }

    if (path === "/api/space" && method === "GET") {
      const view = await stub.view(slot);
      return view ? json(view) : unauthorized();
    }

    if (path === "/api/space/ws-ticket" && method === "POST") {
      const ticket = await stub.wsTicket(slot);
      if (!ticket) return unauthorized();
      const body: WsTicketResponse = { ticket };
      return json(body);
    }

    if (path === "/api/space/intent" && method === "POST") {
      const body = await readJson(request);
      if (body === undefined) return error("bad_request");
      const res = await stub.intent(slot, body);
      if (res.ok) return json(res);
      return error(res.error, res.error === "unauthorized" ? 401 : undefined);
    }

    if (path === "/api/space/blob" && method === "POST") {
      const buf = await readLimited(request, MAX_BLOB_BYTES);
      if (!buf) return error("bad_request");
      const res = await stub.putBlob(slot, buf);
      return res.ok ? json({ blobId: res.blobId }, 201) : error(res.error);
    }

    const blob = /^\/api\/space\/blob\/([0-9a-f]{32})$/.exec(path);
    if (blob && method === "GET") {
      const bytes = await stub.getBlob(blob[1]!);
      if (!bytes) return error("bad_request", 404);
      return new Response(bytes, {
        headers: { "content-type": imageType(new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength))) ?? "application/octet-stream", "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
      });
    }

    if (path === "/api/space/push" && method === "POST") {
      const body = await readJson(request);
      const ok = body !== undefined && (await stub.setPush(slot, body));
      return ok ? json({ ok: true }) : error("bad_request");
    }
    if (path === "/api/space/push" && method === "DELETE") {
      return (await stub.deletePush(slot)) ? json({ ok: true }) : unauthorized();
    }

    if (path === "/api/space/end" && method === "POST") {
      await stub.end();
      return new Response(null, { status: 204 });
    }
  }

  return error("bad_request", 404);
}

export default {
  async fetch(request: Request, env: AppEnv): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    let res: Response;
    try {
      res = await route(request, env);
    } catch {
      res = json({ ok: false, error: "bad_request" }, 500);
    }
    if (res.status === 101) return res; // WebSocket upgrade: headers are not ours to change
    const out = new Response(res.body, res);
    out.headers.set("x-content-type-options", "nosniff");
    out.headers.set("referrer-policy", "no-referrer");
    return out;
  },
} satisfies ExportedHandler<AppEnv>;
