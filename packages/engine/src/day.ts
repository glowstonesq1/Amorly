const RESET_HOUR = 4;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    if (formatters.size >= 512) formatters.clear(); // keys come from clients; keep the cache bounded
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(tz, f);
  }
  return f;
}

export function isValidTimezone(tz: string): boolean {
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

/**
 * The Partner's Day for an instant, as YYYY-MM-DD. A Day starts at 4am local wall-clock
 * time, so it stays correct on DST change days (subtracting 4 real hours would not).
 */
export function dayKey(now: number, tz: string): string {
  const parts = Object.fromEntries(
    formatter(tz)
      .formatToParts(new Date(now))
      .map((p) => [p.type, p.value]),
  );
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  const date = new Date(Date.UTC(y, m - 1, d - (Number(parts.hour) < RESET_HOUR ? 1 : 0)));
  return date.toISOString().slice(0, 10);
}

// ---------- calendar dates and wall-clock instants (no 4am reset) ----------

const fullFormatters = new Map<string, Intl.DateTimeFormat>();
function fullFormatter(tz: string): Intl.DateTimeFormat {
  let f = fullFormatters.get(tz);
  if (!f) {
    if (fullFormatters.size >= 512) fullFormatters.clear();
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    fullFormatters.set(tz, f);
  }
  return f;
}

function wallParts(t: number, tz: string): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const p = Object.fromEntries(
    fullFormatter(tz)
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  );
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), mi: Number(p.minute), s: Number(p.second) };
}

/** The calendar date (YYYY-MM-DD) at an instant in a timezone, midnight to midnight. */
export function calendarDate(t: number, tz: string): string {
  const w = wallParts(t, tz);
  return new Date(Date.UTC(w.y, w.m - 1, w.d)).toISOString().slice(0, 10);
}

/** YYYY-MM-DD plus n days. */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The instant at which the wall clock in `tz` reads `hour`:00 on `date`. DST-safe: the offset is read
 * from the zone twice (it can differ either side of a transition). A wall time that does not exist
 * (a spring-forward gap) moves to the next hour that does.
 */
export function instantAt(date: string, hour: number, tz: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, hour);
  const offset = (t: number) => {
    const w = wallParts(t, tz);
    return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(t / 1000) * 1000;
  };
  let t = wall - offset(wall);
  t = wall - offset(t);
  const w = wallParts(t, tz);
  if (calendarDate(t, tz) === date && w.h < hour) t += 3_600_000;
  return t;
}
