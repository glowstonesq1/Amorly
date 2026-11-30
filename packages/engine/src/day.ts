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
