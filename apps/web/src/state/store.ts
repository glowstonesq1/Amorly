import { useSyncExternalStore } from "react";
import type { Credentials, CreateSpaceRequest, Intent, IntentResponse, JoinRequest, PairingCode, SpaceView } from "@amorly/protocol";
import { api, ApiFailure, NetworkError } from "@/api";
import { storage } from "./storage";
import { hashPin, isValidPin, newSalt } from "@/lib/pin";

export interface AppState {
  booted: boolean;
  creds: Credentials | null;
  view: SpaceView | null;
  /** The Space is gone (401 or the server said "ended"). Credentials are already wiped. */
  closed: boolean;
  online: boolean;
  live: boolean;
  queued: number;
  /** Bumps each time a "thinking of you" arrives. */
  pulse: number;
  locked: boolean;
  hasPin: boolean;
  /** Code from createSpace until the first view arrives. */
  invite: PairingCode | null;
}

let state: AppState = {
  booted: false,
  creds: null,
  view: null,
  closed: false,
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  live: false,
  queued: 0,
  pulse: 0,
  locked: false,
  hasPin: false,
  invite: null,
};
const subs = new Set<() => void>();
function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}
export const getState = () => state;
export function useApp<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => select(state),
    () => select(state),
  );
}

const uuid = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;

// ---------- view + closing ----------

function setView(view: SpaceView) {
  set({ view, invite: view.pendingInvite ?? state.invite });
  void storage.setView(view);
}

async function closeSpace() {
  stopLive();
  await storage.wipeSpace();
  set({ creds: null, view: null, closed: true, live: false, queued: 0, invite: null });
}

export async function acknowledgeClosed() {
  set({ closed: false });
}

// ---------- queue (offline intents, replayed in order) ----------

let replaying = false;
async function replay() {
  if (replaying || !state.creds) return;
  replaying = true;
  try {
    let q = await storage.getQueue();
    while (q.length && state.creds) {
      const next = q[0]!;
      try {
        const res = await api.intent(state.creds, next);
        if (res.ok) setView(res.view);
        q = q.slice(1); // applied, or refused by a rule: either way it is done
        await storage.setQueue(q);
        set({ queued: q.length });
      } catch (e) {
        if (e instanceof NetworkError) break;
        if (e instanceof ApiFailure && e.code === "unauthorized") return void (await closeSpace());
        q = q.slice(1);
        await storage.setQueue(q);
        set({ queued: q.length });
      }
    }
  } finally {
    replaying = false;
  }
}

export type SendResult = { ok: true; roll?: number } | { ok: false; error: Extract<IntentResponse, { ok: false }>["error"] | "queued" };
type IntentBody = Intent extends infer I ? (I extends Intent ? Omit<I, "id"> : never) : never;

/** Send an intent. When the network is down it is kept (with its uuid) and replayed later. */
export async function send(body: IntentBody): Promise<SendResult> {
  const creds = state.creds;
  if (!creds) return { ok: false, error: "unauthorized" };
  const intent = { ...body, id: uuid() } as Intent;
  try {
    const res = await api.intent(creds, intent);
    if (res.ok) {
      setView(res.view);
      return res.roll === undefined ? { ok: true } : { ok: true, roll: res.roll };
    }
    return res;
  } catch (e) {
    if (e instanceof NetworkError) {
      if (intent.type === "THINKING_OF_YOU") return { ok: false, error: "queued" };
      const q = [...(await storage.getQueue()), intent];
      await storage.setQueue(q);
      set({ queued: q.length, online: false });
      return { ok: false, error: "queued" };
    }
    if (e instanceof ApiFailure && e.code === "unauthorized") {
      await closeSpace();
      return { ok: false, error: "unauthorized" };
    }
    return { ok: false, error: "bad_request" };
  }
}

// ---------- fetching + live ----------

let lastRefresh = 0;
export async function refresh(force = false): Promise<void> {
  const creds = state.creds;
  if (!creds) return;
  if (!force && Date.now() - lastRefresh < 2000) return;
  lastRefresh = Date.now();
  try {
    setView(await api.getSpace(creds));
    set({ online: true });
  } catch (e) {
    if (e instanceof ApiFailure && e.code === "unauthorized") await closeSpace();
    else if (e instanceof NetworkError) set({ online: false });
  }
}

let stopSocket: (() => void) | null = null;
function startLive() {
  stopLive();
  const creds = state.creds;
  if (!creds) return;
  stopSocket = api.connect(creds, {
    onOpen: () => {
      set({ live: true, online: true });
      void replay().then(() => refresh(true));
    },
    onClose: () => set({ live: false }),
    onMessage: (m) => {
      if (m.type === "view") setView(m.view);
      else if (m.type === "thinking-of-you") set({ pulse: state.pulse + 1 });
      else if (m.type === "ended") void closeSpace();
    },
  });
}
function stopLive() {
  stopSocket?.();
  stopSocket = null;
}

let listening = false;
function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  let hiddenAt = 0;
  const wake = () => {
    void refresh();
    void replay();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAt = Date.now();
    else {
      if (state.hasPin && hiddenAt && Date.now() - hiddenAt > 30_000) set({ locked: true });
      wake();
    }
  });
  window.addEventListener("focus", wake);
  window.addEventListener("online", () => {
    set({ online: true });
    wake();
  });
  window.addEventListener("offline", () => set({ online: false }));
}

// ---------- lifecycle ----------

export async function boot(): Promise<void> {
  if (state.booted) return;
  listen();
  const [creds, view, queue, pin] = await Promise.all([storage.getCreds(), storage.getView(), storage.getQueue(), storage.getPin()]);
  set({ creds: creds ?? null, view: creds ? (view ?? null) : null, queued: queue.length, hasPin: Boolean(pin), locked: Boolean(pin), booted: true });
  if (creds) {
    startLive();
    void refresh(true);
    void replay();
  }
}

async function adopt(creds: Credentials) {
  await storage.setCreds(creds);
  set({ creds, closed: false, view: null });
  startLive();
}

export async function createSpace(req: CreateSpaceRequest): Promise<void> {
  const res = await api.createSpace(req);
  set({ invite: { code: res.code, expiresAt: res.expiresAt } });
  await adopt({ spaceId: res.spaceId, token: res.token, partner: res.partner });
  await refresh(true);
}

export async function joinSpace(req: JoinRequest): Promise<void> {
  const res = await api.join(req);
  await adopt(res);
  await refresh(true);
}

/** Dev bar only: act as the other Device. */
export async function switchDevice(creds: Credentials): Promise<void> {
  stopLive();
  await storage.setCreds(creds);
  set({ creds, view: null });
  startLive();
  await refresh(true);
}

export async function endSpace(): Promise<void> {
  const creds = state.creds;
  if (!creds) return;
  try {
    await api.endSpace(creds);
  } catch (e) {
    if (e instanceof NetworkError) throw e;
  }
  stopLive();
  await storage.wipeSpace();
  set({ creds: null, view: null, closed: true, live: false, queued: 0, invite: null });
}

// ---------- app PIN ----------

export async function setPin(pin: string): Promise<boolean> {
  if (!isValidPin(pin)) return false;
  const salt = newSalt();
  await storage.setPin({ salt, hash: await hashPin(pin, salt) });
  set({ hasPin: true });
  return true;
}
export async function clearPin(): Promise<void> {
  await storage.clearPin();
  set({ hasPin: false, locked: false });
}
export async function unlock(pin: string): Promise<boolean> {
  const rec = await storage.getPin();
  if (!rec) {
    set({ locked: false });
    return true;
  }
  const ok = (await hashPin(pin, rec.salt)) === rec.hash;
  if (ok) set({ locked: false });
  return ok;
}
export function lockNow() {
  if (state.hasPin) set({ locked: true });
}

/** Test seam. */
export function __resetForTests(patch: Partial<AppState> = {}) {
  stopLive();
  state = { ...state, booted: false, creds: null, view: null, closed: false, live: false, queued: 0, pulse: 0, locked: false, hasPin: false, invite: null, ...patch };
  subs.forEach((f) => f());
}
export function __setForTests(patch: Partial<AppState>) {
  set(patch);
}
