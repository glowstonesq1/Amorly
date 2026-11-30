import { env } from "cloudflare:workers";
import { SELF, runInDurableObject } from "cloudflare:test";
import type { CreateSpaceResponse, Intent, SpaceView } from "@amorly/protocol";
import { hashCode, normaliseCode } from "../src/pairing";
import type { SpaceViewX } from "../src/wire";

export const ORIGIN = "https://amorly.test";
let ipCounter = 0;
export const freshIp = () => `10.1.${(++ipCounter >> 8) & 255}.${ipCounter & 255}`;

export interface Creds {
  spaceId: string;
  token: string;
  partner: 0 | 1;
}

export type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function call(
  method: string,
  path: string,
  opts: { creds?: Pick<Creds, "spaceId" | "token">; body?: unknown; raw?: BodyInit; ip?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; json: Json; text: string; res: Response }> {
  const headers: Record<string, string> = { "CF-Connecting-IP": opts.ip ?? freshIp(), ...opts.headers };
  if (opts.creds) headers.authorization = `Bearer ${opts.creds.spaceId}.${opts.creds.token}`;
  let body: BodyInit | undefined = opts.raw;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers["content-type"] = "application/json";
  }
  const res = await SELF.fetch(new Request(ORIGIN + path, { method, headers, body }));
  const text = (res.headers.get("content-type") ?? "").includes("json") || !res.ok ? await res.text() : (await res.arrayBuffer(), "");
  let json: Json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text, res };
}

export const createBody = (over: Json = {}) => ({
  displayName: "Asha",
  tz: "Asia/Kolkata",
  companion: "cat",
  tone: "playful",
  duration: 30,
  adult: true,
  ...over,
});

export async function create(over: Json = {}, ip?: string) {
  const r = await call("POST", "/api/spaces", { body: createBody(over), ip });
  return { ...r, made: r.json as CreateSpaceResponse };
}

export async function join(code: string, over: Json = {}, ip?: string) {
  return call("POST", "/api/pair", {
    body: { code, displayName: "Ben", tz: "America/New_York", adult: true, ...over },
    ip,
  });
}

/** A fully paired Space. */
export async function pair(over: Json = {}) {
  const { made } = await create(over);
  const j = await join(made.code);
  const a: Creds = { spaceId: made.spaceId, token: made.token, partner: 0 };
  const b: Creds = { spaceId: made.spaceId, token: j.json.token, partner: 1 };
  return { a, b, code: made.code, spaceId: made.spaceId };
}

export const spaceStub = (spaceId: string) => env.SPACE.get(env.SPACE.idFromString(spaceId));
const rawStub = (spaceId: string) => spaceStub(spaceId) as unknown as DurableObjectStub;

export async function codeStub(code: string) {
  return env.PAIRING.get(env.PAIRING.idFromName(await hashCode(normaliseCode(code)!)));
}

let intentCounter = 0;
export const iid = () => `intent-${Date.now()}-${++intentCounter}`;

export async function intent(c: Creds, i: Omit<Intent, "id"> & Json) {
  return call("POST", "/api/space/intent", { creds: c, body: { id: iid(), ...i } });
}

export async function getView(c: Creds): Promise<SpaceViewX> {
  const r = await call("GET", "/api/space", { creds: c });
  if (r.status !== 200) throw new Error(`view failed ${r.status}`);
  return r.json;
}

/** Resolve whatever the Partner's Tile asks for. */
export async function resolvePending(c: Creds) {
  const v = await getView(c);
  const p = v.road.partners[c.partner].pending;
  if (!p) return;
  if (p.type === "companion") {
    await intent(c, p.stage === 0 ? { type: "NAME_COMPANION", name: "Mochi" } : { type: "CONTINUE" });
  } else if (p.kind === "choice") {
    await intent(c, { type: "CHOOSE", option: 0 });
  } else if (p.kind === "moment") {
    await intent(c, { type: "CONTINUE", answer: { kind: "text", text: "hello" } });
  } else {
    await intent(c, { type: "CONTINUE" });
  }
}

export async function advance(spaceId: string, ms: number) {
  await spaceStub(spaceId).testAdvance(ms);
}

/** Edit the raw road state inside the DO (used to stage specific Tiles; the API cannot choose its dice). */
export async function patchRoad(spaceId: string, fn: (road: Json) => void) {
  await runInDurableObject(rawStub(spaceId), async (instance: DurableObject) => {
    const inst = instance as Json;
    const road = inst.road();
    fn(road);
    inst.setKv("road", road);
  });
}

export async function dumpStorage(spaceId: string): Promise<{ text: string; tables: number; keys: number; alarm: number | null }> {
  return runInDurableObject(rawStub(spaceId), async (_inst: unknown, state: DurableObjectState) => {
    const tables = state.storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'").toArray();
    let text = "";
    for (const t of tables) {
      for (const row of state.storage.sql.exec(`SELECT * FROM "${t.name}"`).toArray()) {
        text += JSON.stringify(row, (_k, v) => (v instanceof ArrayBuffer ? Array.from(new Uint8Array(v)).join(",") : v)) + "\n";
      }
    }
    const keys = (await state.storage.list()).size;
    return { text, tables: tables.length, keys, alarm: await state.storage.getAlarm() };
  });
}

export function webp(bytes = 64): Uint8Array {
  const b = new Uint8Array(bytes);
  b.set(new TextEncoder().encode("RIFF"), 0);
  b.set(new TextEncoder().encode("WEBP"), 8);
  return b;
}

export async function openSocket(c: Creds) {
  const res = await SELF.fetch(
    new Request(`${ORIGIN}/api/space/ws?auth=${c.spaceId}.${c.token}`, { headers: { Upgrade: "websocket", "CF-Connecting-IP": freshIp() } }),
  );
  const ws = res.webSocket;
  if (!ws) return { res, ws: null, msgs: [] as Json[], closed: Promise.resolve(0) };
  ws.accept();
  const msgs: Json[] = [];
  const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e: CloseEvent) => resolve(e.code)));
  ws.addEventListener("message", (e: MessageEvent) => {
    try {
      msgs.push(JSON.parse(e.data as string));
    } catch {
      msgs.push(e.data);
    }
  });
  return { res, ws, msgs, closed };
}
