/*
 * Alle Anfragen an fremde Dienste stehen in dieser Datei. Jede hat ein Zeitlimit und prüft die Antwort.
 *   Open-Meteo   Vorhersage, Luft, Ortssuche (kostenlos für werbefreie, nicht kommerzielle Seiten)
 *   Bright Sky   Daten des Deutschen Wetterdienstes: amtliche Warnungen und Radar
 *   RainViewer   weltweites Radar (USA), erst nach ausdrücklicher Zustimmung
 */
import { POLLEN_KEYS } from './air.js';
import { MODEL_IDS } from './mix.js';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const SEARCH = 'https://geocoding-api.open-meteo.com/v1/search';
const BRIGHTSKY = 'https://api.brightsky.dev';
const RAINVIEWER = 'https://api.rainviewer.com/public/weather-maps.json';

const CURRENT = 'temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,is_day';
const HOURLY = 'temperature_2m,apparent_temperature,precipitation,precipitation_probability,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,snow_depth,is_day';
const MIXED = 'temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m';
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,uv_index_max,sunrise,sunset';

/** kind: 'offline' (kein Netz), 'timeout' (antwortet nicht), 'server' (hat selbst einen Fehler), 'refused' (will die Anfrage so nicht), 'outside' (Ort nicht abgedeckt) */
export class ServiceError extends Error {
  constructor(kind, detail = '') {
    super(`${kind} ${detail}`.trim());
    this.kind = kind;
  }
}

async function getJson(url, params = {}, { timeout = 12000, notFound = 'server' } = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  const target = new URL(url);
  Object.entries(params).forEach(([key, value]) => target.searchParams.set(key, value));
  try {
    const response = await fetch(target, { signal: stop.signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (!response.ok) throw new ServiceError(response.status === 404 ? notFound : response.status < 500 ? 'refused' : 'server', String(response.status));
    return await response.json(); // das Zeitlimit gilt auch für das Laden des Inhalts
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    if (stop.signal.aborted) throw new ServiceError('timeout');
    throw new ServiceError(globalThis.navigator?.onLine === false ? 'offline' : 'server', error.message);
  } finally {
    clearTimeout(timer);
  }
}

/** Einmal wiederholen, wenn der Dienst nur kurz hakt. */
async function withRetry(request, reasons = ['server', 'timeout']) {
  try {
    return await request();
  } catch (error) {
    if (!reasons.includes(error.kind)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 800));
    return request();
  }
}

const at = ({ lat, lon }) => ({ latitude: lat, longitude: lon });

const PATIENCE = 2500; // so lange wartet die Vorhersage noch auf die anderen Modelle, dann geht es ohne sie

/** Vorhersage des Modells, das für den Ort am besten passt, dazu als „models“ die Stundenwerte der anderen (oder null) */
export async function forecast(place) {
  const span = { ...at(place), timezone: 'auto', timeformat: 'unixtime', past_days: 1, forecast_days: 7 };
  const others = withRetry(() => getJson(FORECAST, { ...span, hourly: MIXED, models: MODEL_IDS.join(',') }), ['server']).then((raw) => raw.hourly ?? null, () => null);
  const own = await withRetry(() => getJson(FORECAST, { ...span, current: CURRENT, hourly: HOURLY, daily: DAILY, minutely_15: 'precipitation', forecast_minutely_15: 12 }));
  const models = await Promise.race([others, new Promise((resolve) => setTimeout(resolve, PATIENCE, null))]);
  return { ...own, models };
}

export const air = (place) => getJson(AIR, {
  ...at(place), timezone: 'auto', timeformat: 'unixtime', forecast_days: 1,
  current: 'european_aqi,pm2_5,pm10,ozone', hourly: POLLEN_KEYS.join(','),
});

/** Temperaturen aller gemerkten Orte in einer einzigen Anfrage. Rückgabe in derselben Reihenfolge. */
export async function temperatures(places) {
  if (!places.length) return [];
  const raw = await getJson(FORECAST, {
    latitude: places.map((p) => p.lat).join(','), longitude: places.map((p) => p.lon).join(','),
    timeformat: 'unixtime', current: 'temperature_2m,weather_code,is_day', forecast_days: 1,
  });
  return [raw].flat().map((r) => r.current);
}

export const search = async (text) => sortPlaces(await getJson(SEARCH, { name: text, count: 30, language: 'de', format: 'json' }), text);

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/**
 * Treffer ordnen: Orte, die wirklich so heißen, dann deutsche, dann große. Open-Meteo sucht auch in alten und
 * fremdsprachigen Namen und stellt sonst zum Beispiel bei „Neustadt“ das polnische Wejherowo nach oben.
 */
export function sortPlaces(raw, text, count = 10) {
  const wanted = plain(text);
  const score = (r) => (plain(r.name).startsWith(wanted) ? 4 : plain(r.name).includes(wanted) ? 2 : 0) + (r.country_code === 'DE' ? 1 : 0);
  const list = [...(raw.results ?? [])].sort((a, b) => score(b) - score(a) || (b.population ?? 0) - (a.population ?? 0)).slice(0, count);
  const same = (r) => list.filter((o) => o.name === r.name && o.admin1 === r.admin1).length > 1;
  return list.map((r) => ({
    name: r.name,
    sub: [same(r) ? r.admin3 ?? r.admin2 : null, r.admin1, r.country].filter((part, i, all) => part && all.indexOf(part) === i).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

/** Warnungen und Name des Ortes. Außerhalb Deutschlands: Fehler mit kind 'outside'. */
export const alerts = ({ lat, lon }) => withRetry(() => getJson(`${BRIGHTSKY}/alerts`, { lat, lon }, { notFound: 'outside' }));

const iso = (ms) => new Date(Math.floor(ms / 300000) * 300000).toISOString().slice(0, 16) + 'Z';
const MINUTE = 60000;

/** Radar im Umkreis (Meter) um den Ort, alle 5 Minuten ein Bild. */
export const radar = ({ lat, lon }, now, { distance, before = 0, after = 125 }) => getJson(`${BRIGHTSKY}/radar`, {
  lat, lon, distance, format: 'compressed', date: iso(now - before * MINUTE), last_date: iso(now + after * MINUTE),
}, { timeout: 20000, notFound: 'outside' });

/** Weltweites Radar der letzten zwei Stunden: [{ time, url }] mit Kachel-Adressen für die Karte */
export async function worldRadar() {
  const raw = await getJson(RAINVIEWER);
  return [...(raw.radar?.past ?? []), ...(raw.radar?.nowcast ?? [])].map((f) => ({ time: f.time * 1000, url: `${raw.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png` }));
}
