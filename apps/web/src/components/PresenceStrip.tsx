import { useEffect, useRef, useState } from "react";
import type { PartnerView } from "@amorly/protocol";
import { fetchWeather, type Weather as W } from "@/lib/weather";
import { localTime } from "@/lib/time";
import { useNow } from "@/lib/hooks";
import { t } from "@/i18n";
import { HeartGlyph, MoonGlyph, SunGlyph, Weather } from "./Icons";
import { hourOf, hoursAhead } from "@/lib/together";
import { detectTimezone } from "@/lib/time";
import { buzz } from "@/lib/motion";

export interface PresenceProps {
  who: 0 | 1;
  partner: PartnerView;
  self: PartnerView;
  pulse: number;
  readOnly: boolean;
  onThink: () => Promise<"sent" | "rate_limited" | "queued" | "failed">;
}

const WEATHER_KEY = {
  clear: "weather.clear",
  partly: "weather.partly",
  cloud: "weather.cloud",
  fog: "weather.fog",
  rain: "weather.rain",
  snow: "weather.snow",
  storm: "weather.storm",
} as const;

export function PresenceStrip({ who, partner, self, pulse, readOnly, onThink }: PresenceProps) {
  const now = useNow(30_000);
  const [weather, setWeather] = useState<W | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [received, setReceived] = useState(false);
  const first = useRef(pulse);

  useEffect(() => {
    setWeather(null);
    if (partner.lat == null || partner.lon == null) return;
    const ctl = new AbortController();
    void fetchWeather(partner.lat, partner.lon, ctl.signal).then((w) => !ctl.signal.aborted && setWeather(w));
    return () => ctl.abort();
  }, [partner.lat, partner.lon]);

  useEffect(() => {
    if (pulse === first.current) return;
    setReceived(true);
    buzz(24);
    const id = setTimeout(() => setReceived(false), 6000);
    return () => clearTimeout(id);
  }, [pulse]);

  const name = partner.name ?? t("who.partner");
  async function think() {
    const r = await onThink();
    setNote(r === "sent" ? t("presence.sent") : r === "rate_limited" ? t("presence.rateLimited", { name }) : r === "queued" ? t("presence.queued") : t("presence.failed"));
    buzz(10);
    setTimeout(() => setNote(null), 4500);
  }

  const myTz = self.tz ?? detectTimezone();
  const gap = partner.tz ? hoursAhead(now, partner.tz, myTz) : 0;
  const gapText = gap === 0 ? t("clocks.same") : t(gap > 0 ? "clocks.ahead" : "clocks.behind", { name, h: fmtGap(Math.abs(gap)) });

  return (
    <header className="presence clocks" data-received={received || undefined} aria-label={t("clocks.region")}>
      <Clock label={t("clocks.you")} tz={myTz} now={now} who={who === 0 ? 1 : 0} city={self.city} />
      <div className="presence-act">
        <button type="button" className="heart-btn" onClick={() => void think()} disabled={readOnly} aria-label={t("presence.think", { name })}>
          <HeartGlyph width={24} height={24} />
          <span className="ring" aria-hidden="true" />
        </button>
      </div>
      <Clock label={name} tz={partner.tz} now={now} who={who} city={partner.city} weather={weather} />
      <p className="clocks-gap small">{partner.tz ? gapText : t("presence.noTime")}</p>
      <p className="presence-note small" role="status" aria-live="polite">
        {received ? t("presence.received", { name }) : (note ?? "")}
      </p>
    </header>
  );
}

function fmtGap(h: number): string {
  const whole = Math.floor(h);
  const mins = Math.round((h - whole) * 60);
  if (mins === 0) return `${whole}h`;
  if (mins === 30) return `${whole}\u00bdh`;
  return `${whole}h ${mins}m`;
}

function phaseKey(hour: number) {
  if (hour >= 5 && hour < 12) return "clocks.morning" as const;
  if (hour >= 12 && hour < 17) return "clocks.afternoon" as const;
  if (hour >= 17 && hour < 22) return "clocks.evening" as const;
  return "clocks.night" as const;
}

function Clock({ label, tz, now, who, city, weather }: { label: string; tz: string | null; now: number; who: 0 | 1; city: string | null; weather?: W | null }) {
  const hour = tz ? hourOf(now, tz) : 12;
  const day = hour >= 6 && hour < 19;
  return (
    <div className="clock" data-who={who} data-day={day || undefined}>
      <p className="clock-name">
        <span className="dot" data-who={who} aria-hidden="true" />
        {label}
      </p>
      <p className="clock-time">{tz ? localTime(now, tz) : "—"}</p>
      <p className="clock-meta small">
        {day ? <SunGlyph width={14} height={14} /> : <MoonGlyph width={14} height={14} />}
        <span>{t(phaseKey(hour))}</span>
        {weather && (
          <span className="weather" title={t(WEATHER_KEY[weather.kind])}>
            <Weather kind={weather.kind} isDay={weather.isDay} width={16} height={16} />
            <span className="sr-only">{t(WEATHER_KEY[weather.kind])}</span>
          </span>
        )}
        {city && <span className="clock-city">{city}</span>}
      </p>
    </div>
  );
}
