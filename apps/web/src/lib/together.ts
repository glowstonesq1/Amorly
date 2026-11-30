// Time maths for Our Week and the Together card. Blocks are absolute instants; every label is
// rendered in whichever timezone is asked for, so the two Partners never have to convert in their heads.
import { overlap, SLOT_MS, type AvailBlock, type Availability } from "@amorly/engine";

export const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function parts(t: number, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const o = Object.fromEntries(f.formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));
  return o as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
}

/** Offset of `tz` from UTC at instant t, in ms. */
function offset(t: number, tz: string): number {
  const p = parts(t, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** Local midnight of the calendar day `days` after the one containing t, snapped down to a 30-minute slot. */
export function localDayStart(t: number, tz: string, days = 0): number {
  const p = parts(t, tz);
  const wall = Date.UTC(p.year, p.month - 1, p.day + days);
  let guess = wall - offset(wall, tz);
  guess = wall - offset(guess, tz); // second pass settles DST edges
  return Math.floor(guess / SLOT_MS) * SLOT_MS;
}

export function hourOf(t: number, tz: string): number {
  return parts(t, tz).hour;
}

export function fmtTime(t: number, tz: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(t));
}
export function fmtHour(t: number, tz: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", timeZone: tz }).format(new Date(t));
}
export function fmtDay(t: number, tz: string, style: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat(undefined, { weekday: style, timeZone: tz }).format(new Date(t));
}
export function fmtDate(t: number, tz: string): string {
  return new Intl.DateTimeFormat(undefined, { day: "numeric", timeZone: tz }).format(new Date(t));
}
export function fmtRange(a: number, b: number, tz: string): string {
  return `${fmtTime(a, tz)} – ${fmtTime(b, tz)}`;
}

/** "Today", "Tomorrow" or a weekday, in tz. */
export function dayWord(t: number, now: number, tz: string, today: string, tomorrow: string): string {
  const d = Math.round((localDayStart(t, tz) - localDayStart(now, tz)) / DAY);
  return d === 0 ? today : d === 1 ? tomorrow : fmtDay(t, tz, "long");
}

/** Whole hours between two timezones right now (may be fractional, e.g. 5.5 or 10.5). */
export function hoursAhead(now: number, theirTz: string, myTz: string): number {
  return (offset(now, theirTz) - offset(now, myTz)) / HOUR;
}

export function isNight(t: number, tz: string): boolean {
  const h = hourOf(t, tz);
  return h >= 23 || h < 7;
}

/** The next window where both are free, ending after now, at least 30 minutes long. */
export function nextOverlap(a: AvailBlock[], b: AvailBlock[], now: number): { start: number; end: number } | null {
  return overlap(a, b).find((r) => r.end > now && r.end - Math.max(r.start, now) >= SLOT_MS) ?? null;
}

export function overlapsIn(a: AvailBlock[], b: AvailBlock[], from: number, to: number) {
  return overlap(a, b).filter((r) => r.end > from && r.start < to);
}

/** What each half hour of [start, start + n * SLOT) holds. */
export function slotsOf(blocks: AvailBlock[], start: number, n: number): (Availability | null)[] {
  const out: (Availability | null)[] = new Array(n).fill(null);
  for (const b of blocks) {
    const i0 = Math.max(0, Math.floor((b.start - start) / SLOT_MS));
    const i1 = Math.min(n, Math.ceil((b.end - start) / SLOT_MS));
    for (let i = i0; i < i1; i++) out[i] = b.kind;
  }
  return out;
}

/** Turn per-slot kinds back into blocks. */
export function blocksOf(slots: (Availability | null)[], start: number): AvailBlock[] {
  const out: AvailBlock[] = [];
  slots.forEach((k, i) => {
    if (!k) return;
    const s = start + i * SLOT_MS;
    const last = out[out.length - 1];
    if (last && last.kind === k && last.end === s) last.end = s + SLOT_MS;
    else out.push({ start: s, end: s + SLOT_MS, kind: k });
  });
  return out;
}

/** Whole local days from today until the day of `at` (0 = today), in tz. */
export function daysUntil(at: number, now: number, tz: string): number {
  return Math.round((localDayStart(at, tz) - localDayStart(now, tz)) / DAY);
}

/** "in 3h 20m", "in 45m", or "" when it has started. */
export function untilLabel(at: number, now: number): { h: number; m: number } | null {
  const ms = at - now;
  if (ms <= 0) return null;
  const mins = Math.round(ms / 60_000);
  return { h: Math.floor(mins / 60), m: mins % 60 };
}
