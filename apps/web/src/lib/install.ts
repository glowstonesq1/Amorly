import { storage, type ManifestChoice } from "@/state/storage";

const FILES: Record<ManifestChoice, string> = {
  neutral: "/manifest-neutral.webmanifest",
  romantic: "/manifest-romantic.webmanifest",
};
const TITLES: Record<ManifestChoice, string> = { neutral: "Daybook", romantic: "Amorly" };
const ICONS: Record<ManifestChoice, string> = { neutral: "/icons/neutral-180.png", romantic: "/icons/romantic-180.png" };

/** Swap which manifest the page points at. It only matters at install time: the installed app keeps what it was given. */
export function applyManifest(choice: ManifestChoice): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (link) link.href = FILES[choice];
  const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (title) title.content = TITLES[choice];
  const touch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (touch) touch.href = ICONS[choice];
}

export async function loadManifestChoice(): Promise<ManifestChoice> {
  const c = await storage.getManifest();
  applyManifest(c);
  return c;
}

export async function chooseManifest(c: ManifestChoice): Promise<void> {
  applyManifest(c);
  await storage.setManifest(c);
}

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
