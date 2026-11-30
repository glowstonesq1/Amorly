import { useEffect, useRef, useState } from "react";
import type { PartnerView } from "@amorly/protocol";
import { fetchWeather, type Weather as W } from "@/lib/weather";
import { localTime } from "@/lib/time";
import { useNow } from "@/lib/hooks";
import { t } from "@/i18n";
import { HeartGlyph, Weather } from "./Icons";
import { buzz } from "@/lib/motion";

export interface PresenceProps {
  who: 0 | 1;
  partner: PartnerView;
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

export function PresenceStrip({ who, partner, pulse, readOnly, onThink }: PresenceProps) {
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

  return (
    <header className="presence" data-received={received || undefined}>
      <div className="presence-who">
        <span className="dot" data-who={who} aria-hidden="true" />
        <div>
          <p className="presence-name">{name}</p>
          <p className="small muted">
            {partner.tz ? t("presence.localTime", { time: localTime(now, partner.tz) }) : t("presence.noTime")}
            {partner.city ? ` · ${partner.city}` : ""}
          </p>
        </div>
        {weather && (
          <span className="weather" title={t(WEATHER_KEY[weather.kind])}>
            <Weather kind={weather.kind} isDay={weather.isDay} width={24} height={24} />
            <span className="sr-only">{t(WEATHER_KEY[weather.kind])}</span>
          </span>
        )}
      </div>
      <div className="presence-act">
        <button type="button" className="heart-btn" onClick={() => void think()} disabled={readOnly} aria-label={t("presence.think", { name })}>
          <HeartGlyph width={24} height={24} />
          <span className="ring" aria-hidden="true" />
        </button>
      </div>
      <p className="presence-note small" role="status" aria-live="polite">
        {received ? t("presence.received", { name }) : (note ?? "")}
      </p>
    </header>
  );
}
