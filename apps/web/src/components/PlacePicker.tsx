import { useEffect, useId, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import { searchCities, type GeoResult } from "@/lib/weather";
import { listTimezones } from "@/lib/time";

export interface Place {
  tz: string;
  city?: { name: string; lat: number; lon: number };
}

/** "GMT+5:30" for a zone, right now. */
export function offsetLabel(tz: string, at = Date.now()): string {
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date(at));
    return p.find((x) => x.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

/** Browsers still list some zones under their old names; show and store the names people know. */
const MODERN: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};
export function modernZone(tz: string): string {
  const m = MODERN[tz];
  if (!m) return tz;
  try {
    new Intl.DateTimeFormat("en", { timeZone: m });
    return m;
  } catch {
    return tz;
  }
}

export function zoneName(tz: string): string {
  const last = modernZone(tz).split("/").pop() ?? tz;
  return last.replace(/_/g, " ");
}

type Option = { key: string; label: string; sub: string; place: Place };

/**
 * One box for "where are you": type a city or a timezone, pick from suggestions.
 * A city brings its own timezone, so most people pick once and are done.
 */
export function PlacePicker({ id, value, onPick, withCity = true }: { id: string; value: string; onPick: (p: Place) => void; withCity?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [cities, setCities] = useState<GeoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const zones = useMemo(() => [...new Set(listTimezones().map(modernZone))], []);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setCities([]);
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    const id = setTimeout(() => {
      void searchCities(term, ctl.signal).then((r) => {
        if (!ctl.signal.aborted) {
          setCities(r.filter((c) => c.timezone));
          setLoading(false);
        }
      });
    }, 220);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [q]);

  const norm = (s: string) => s.toLowerCase().replace(/[_\s/-]+/g, " ").trim();
  const term = norm(q);
  const zoneHits = term.length >= 2 ? zones.filter((z) => norm(z).includes(term) || norm(offsetLabel(z)).includes(term)).slice(0, 4) : [];

  const options: Option[] = [
    ...cities.slice(0, 5).map((c) => ({
      key: `c${c.id}`,
      label: c.name,
      sub: [c.admin1, c.country].filter(Boolean).join(", ") + ` · ${offsetLabel(c.timezone!)}`,
      place: {
        tz: modernZone(c.timezone!),
        ...(withCity ? { city: { name: c.name, lat: Math.round(c.latitude * 100) / 100, lon: Math.round(c.longitude * 100) / 100 } } : {}),
      },
    })),
    ...zoneHits.filter((z) => !cities.some((c) => c.timezone === z)).map((z) => ({ key: `z${z}`, label: zoneName(z), sub: `${t("place.zone")} · ${z.replace(/_/g, " ")} · ${offsetLabel(z)}`, place: { tz: z } })),
  ];

  function pick(o: Option) {
    onPick(o.place);
    setQ("");
    setOpen(false);
  }

  useEffect(() => {
    const close = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const showList = open && q.trim().length >= 2;
  return (
    <div className="place" ref={wrap}>
      <p className="place-now">
        <span>{zoneName(value)}</span>
        <span className="small muted">
          {modernZone(value).replace(/_/g, " ")} · {offsetLabel(value)}
        </span>
      </p>
      <input
        id={id}
        className="input"
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && options[active] ? `${listId}-${active}` : undefined}
        placeholder={withCity ? t("place.placeholder") : t("place.placeholderTz")}
        value={q}
        autoComplete="off"
        enterKeyHint="search"
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!showList || options.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => (a + 1) % options.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a - 1 + options.length) % options.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(options[active]!);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {showList && (
        <ul className="place-list" id={listId} role="listbox" aria-label={t("place.results")}>
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              onPointerEnter={() => setActive(i)}
            >
              <span className="place-label">{o.label}</span>
              <span className="small muted">{o.sub}</span>
            </li>
          ))}
          {options.length === 0 && <li className="place-empty small muted">{loading ? t("place.searching") : t("place.none")}</li>}
        </ul>
      )}
    </div>
  );
}
