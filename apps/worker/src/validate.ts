import type { CreateSpaceRequest, JoinRequest } from "@amorly/protocol";
import { isValidTimezone } from "@amorly/engine";
import { cleanText, isRecord } from "./util";

const COMPANIONS = ["cat", "dog", "baby", "plant"] as const;
const TONES = ["sweet", "playful"] as const;
const DURATIONS = [7, 30, 90, null];

function name(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = cleanText(v);
  return t.length >= 1 && t.length <= 24 ? t : null;
}

export function parseCreate(body: unknown): CreateSpaceRequest | null {
  if (!isRecord(body)) return null;
  const displayName = name(body.displayName);
  if (!displayName || body.adult !== true) return null;
  if (typeof body.tz !== "string" || !isValidTimezone(body.tz)) return null;
  if (!COMPANIONS.includes(body.companion as never) || !TONES.includes(body.tone as never)) return null;
  if (!DURATIONS.includes(body.duration as never)) return null;
  return {
    displayName,
    tz: body.tz,
    companion: body.companion as CreateSpaceRequest["companion"],
    tone: body.tone as CreateSpaceRequest["tone"],
    duration: body.duration as CreateSpaceRequest["duration"],
    adult: true,
  };
}

export function parseJoin(body: unknown): JoinRequest | null {
  if (!isRecord(body)) return null;
  const displayName = name(body.displayName);
  if (!displayName || body.adult !== true || typeof body.code !== "string") return null;
  if (typeof body.tz !== "string" || !isValidTimezone(body.tz)) return null;
  return { code: body.code, displayName, tz: body.tz, adult: true };
}
