import type { ApiError, Credentials, IntentResponse, ServerMessage } from "@amorly/protocol";
import { ApiFailure, NetworkError, type Api, type SocketHandlers } from "./types";

const auth = (c: Credentials) => ({ Authorization: `Bearer ${c.spaceId}.${c.token}` });

async function call(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch {
    throw new NetworkError();
  }
}

async function failure(res: Response): Promise<never> {
  if (res.status === 401) throw new ApiFailure("unauthorized");
  let code: ApiError["error"] = "bad_request";
  try {
    const body = (await res.json()) as Partial<ApiError>;
    if (body.error) code = body.error;
  } catch {
    /* no body */
  }
  if (res.status === 429) code = "rate_limited";
  throw new ApiFailure(code);
}

async function json<T>(path: string, init: RequestInit): Promise<T> {
  const res = await call(path, init);
  if (!res.ok) return failure(res);
  return (await res.json()) as T;
}

const post = (body: unknown, extra?: HeadersInit): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...extra },
  body: JSON.stringify(body),
});

const blobCache = new Map<string, Promise<string>>();

export const realApi: Api = {
  createSpace: (req) => json("/api/spaces", post(req)),
  join: (req) => json("/api/pair", post(req)),
  getSpace: (c) => json("/api/space", { headers: auth(c) }),

  async intent(c, intent) {
    const res = await call("/api/space/intent", post(intent, auth(c)));
    if (res.status === 401) throw new ApiFailure("unauthorized");
    if (res.status === 429) return { ok: false, error: "rate_limited" } satisfies IntentResponse;
    try {
      return (await res.json()) as IntentResponse;
    } catch {
      return { ok: false, error: "bad_request" } satisfies IntentResponse;
    }
  },

  async uploadBlob(c, blob) {
    const res = await call("/api/space/blob", {
      method: "POST",
      headers: { "Content-Type": blob.type || "application/octet-stream", ...auth(c) },
      body: blob,
    });
    if (!res.ok) return failure(res);
    return (await res.json()) as { blobId: string };
  },

  blobUrl(c, blobId) {
    const key = `${c.spaceId}/${blobId}`;
    let hit = blobCache.get(key);
    if (!hit) {
      hit = (async () => {
        const res = await call(`/api/space/blob/${encodeURIComponent(blobId)}`, { headers: auth(c) });
        if (!res.ok) return failure(res);
        return URL.createObjectURL(await res.blob());
      })();
      hit.catch(() => blobCache.delete(key));
      blobCache.set(key, hit);
    }
    return hit;
  },

  async vapidKey() {
    return (await json<{ publicKey: string }>("/api/vapid", {})).publicKey;
  },

  async pushSubscribe(c, sub) {
    await json("/api/space/push", post(sub, auth(c)));
  },
  async pushUnsubscribe(c) {
    await json("/api/space/push", { method: "DELETE", headers: auth(c) });
  },

  async endSpace(c) {
    const res = await call("/api/space/end", { method: "POST", headers: auth(c) });
    if (!res.ok && res.status !== 204) await failure(res);
  },

  connect(c: Credentials, h: SocketHandlers) {
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let attempt = 0;
    let stopped = false;

    const open = async () => {
      if (stopped) return;
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      // Browsers cannot set headers on a WebSocket, so trade the token for a 30-second single-use ticket.
      let ticket: string;
      try {
        ticket = (await json<{ ticket: string }>("/api/space/ws-ticket", post({}, auth(c)))).ticket;
      } catch {
        timer = setTimeout(open, Math.min(30_000, 1000 * 2 ** attempt++));
        return;
      }
      if (stopped) return;
      ws = new WebSocket(`${proto}//${location.host}/api/space/ws?ticket=${c.spaceId}.${ticket}`);
      ws.onopen = () => {
        attempt = 0;
        h.onOpen();
        ping = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) ws.send("ping");
        }, 30_000);
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== "string" || ev.data === "pong") return;
        try {
          h.onMessage(JSON.parse(ev.data) as ServerMessage);
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        clearInterval(ping);
        h.onClose();
        if (stopped) return;
        const wait = Math.min(30_000, 1000 * 2 ** attempt++) * (0.7 + Math.random() * 0.6);
        timer = setTimeout(open, wait);
      };
      ws.onerror = () => ws?.close();
    };
    void open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(ping);
      ws?.close();
    };
  },
};
