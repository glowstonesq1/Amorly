export type WeatherKind = "clear" | "partly" | "cloud" | "fog" | "rain" | "snow" | "storm";

export interface Weather {
  kind: WeatherKind;
  isDay: boolean;
}

export function kindFromCode(code: number): WeatherKind {
  if (code === 0 || code === 1) return "clear";
  if (code === 2) return "partly";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloud";
}

const cache = new Map<string, { at: number; value: Weather }>();
const TTL = 30 * 60 * 1000;

/** Open-Meteo, no key. Called from the browser, only for a city the Partner chose to share. */
export async function fetchWeather(lat: number, lon: number, signal?: AbortSignal): Promise<Weather | null> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=weather_code,is_day`;
    const res = await fetch(url, { signal: signal ?? null });
    if (!res.ok) return null;
    const json = (await res.json()) as { current?: { weather_code?: number; is_day?: number } };
    if (typeof json.current?.weather_code !== "number") return null;
    const value: Weather = { kind: kindFromCode(json.current.weather_code), isDay: json.current.is_day !== 0 };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    return null;
  }
}

export interface GeoResult {
  id: number;
  name: string;
  country?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

/** City search. City level only; never navigator.geolocation. */
export async function searchCities(name: string, signal?: AbortSignal): Promise<GeoResult[]> {
  const q = name.trim();
  if (q.length < 2) return [];
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5`;
    const res = await fetch(url, { signal: signal ?? null });
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: GeoResult[] };
    return json.results ?? [];
  } catch {
    return [];
  }
}
