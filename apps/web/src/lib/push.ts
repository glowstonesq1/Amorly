import type { Credentials } from "@amorly/protocol";
import { api } from "@/api";

export type PushResult = "on" | "denied" | "unsupported" | "error";

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker.getRegistration()) ?? null;
  } catch {
    return null;
  }
}

export async function isPushOn(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  const reg = await registration();
  return Boolean(reg && (await reg.pushManager.getSubscription()));
}

export async function enablePush(c: Credentials): Promise<PushResult> {
  if (!pushSupported()) return "unsupported";
  const reg = await registration();
  if (!reg) return "unsupported";
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return "denied";
    const publicKey = await api.vapidKey();
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    await api.pushSubscribe(c, sub.toJSON());
    return "on";
  } catch {
    return "error";
  }
}

export async function disablePush(c: Credentials): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  await sub?.unsubscribe();
  try {
    await api.pushUnsubscribe(c);
  } catch {
    /* the subscription is already gone locally */
  }
}
