import { dayKey } from "@amorly/engine";

export function detectTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    return tz === "Asia/Calcutta" ? "Asia/Kolkata" : tz; // the old name some browsers still report
  } catch {
    return "UTC";
  }
}

export function listTimezones(): string[] {
  try {
    const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    const list = fn?.("timeZone");
    if (list && list.length) return list;
  } catch {
    /* fall through */
  }
  return [detectTimezone()];
}

export function localTime(now: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(now));
  } catch {
    return "";
  }
}

export function localDate(at: number, tz?: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: tz }).format(new Date(at));
  } catch {
    return new Date(at).toDateString();
  }
}

/** Epoch ms of the next 4am (the Day reset) in a timezone, after `now`. */
export function nextDayStart(now: number, tz: string): number {
  const today = dayKey(now, tz);
  // Step forward in 15 minute slices until the Day key changes; at most 24h of slices, no DST maths needed.
  let t = now;
  const step = 15 * 60 * 1000;
  for (let i = 0; i < 24 * 4 + 8; i++) {
    t += step;
    if (dayKey(t, tz) !== today) return t;
  }
  return now + 24 * 3600 * 1000;
}

/** "4:00" style label for when the next Roll opens, in the viewer's timezone. */
export function nextRollLabel(now: number, tz: string): string {
  return localTime(nextDayStart(now, tz), tz);
}

export function hoursUntil(at: number, now: number): number {
  return (at - now) / 3600000;
}
