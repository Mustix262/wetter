/* Hilfen für die Tests: Antworten im Format der echten Dienste (damit alles ohne Internet läuft) und der Farbkontrast. */

import { MODEL_IDS } from '../js/mix.js';

export const HOUR = 3600000;
export const BERLIN = 'Europe/Berlin';
export const NUERNBERG = { name: 'Nürnberg', sub: 'Bayern', lat: 49.4542, lon: 11.0775 };

/** Mitternacht am 14. Juni 2026 in Berlin (UTC+2). Der erste Tag im Datensatz ist „gestern“, der 13. Juni. */
export const TODAY = Date.UTC(2026, 5, 13, 22);
export const at = (hours) => TODAY + hours * HOUR;

/**
 * Antwort von Open-Meteo. hour(i) liefert Abweichungen vom Grundwetter für die Stunde, die i Stunden nach
 * Mitternacht beginnt (negativ = gestern). Mengen, Böen und Wetter-Nummer stehen wie im Original eine Stunde später.
 */
export function rawForecast({ now = at(12), hour = () => ({}), current = {}, days = {} } = {}) {
  const base = { temp: 15, feels: 14, rain: 0, prob: 0, code: 1, cloud: 0.2, wind: 10, windFrom: 270, gust: 20, pressure: 1015, snowDepth: 0 };
  const all = Array.from({ length: 8 * 24 }, (_, i) => ({ ...base, ...hour(i - 24) }));
  const before = (i, key) => (i ? all[i - 1][key] : base[key]);
  const here = all[Math.floor((now - TODAY) / HOUR) + 24] ?? base;
  const seconds = (ms) => ms / 1000;
  const perDay = (fn) => Array.from({ length: 8 }, (_, d) => fn(all.slice(d * 24, d * 24 + 24), d - 1));
  return {
    timezone: BERLIN,
    current: {
      time: seconds(now), interval: 900, temperature_2m: here.temp, apparent_temperature: here.feels, relative_humidity_2m: 60, dew_point_2m: 7,
      precipitation: here.rain / 4, weather_code: here.code, cloud_cover: here.cloud * 100, pressure_msl: here.pressure,
      wind_speed_10m: here.wind, wind_direction_10m: here.windFrom, wind_gusts_10m: here.gust, is_day: 1, ...current,
    },
    minutely_15: { time: Array.from({ length: 12 }, (_, i) => seconds(now) + (i + 1) * 900), precipitation: new Array(12).fill(0) },
    hourly: {
      time: all.map((_, i) => seconds(at(i - 24))),
      temperature_2m: all.map((h) => h.temp), apparent_temperature: all.map((h) => h.feels), cloud_cover: all.map((h) => h.cloud * 100),
      wind_speed_10m: all.map((h) => h.wind), wind_direction_10m: all.map((h) => h.windFrom), pressure_msl: all.map((h) => h.pressure),
      snow_depth: all.map((h) => h.snowDepth), is_day: all.map((_, i) => (i % 24 >= 5 && i % 24 < 21 ? 1 : 0)),
      precipitation: all.map((_, i) => before(i, 'rain')), precipitation_probability: all.map((_, i) => before(i, 'prob')),
      weather_code: all.map((_, i) => before(i, 'code')), wind_gusts_10m: all.map((_, i) => before(i, 'gust')),
    },
    daily: {
      time: perDay((_, d) => seconds(at(d * 24))), weather_code: perDay((h) => Math.max(...h.map((x) => x.code))),
      temperature_2m_max: perDay((h) => Math.max(...h.map((x) => x.temp))), temperature_2m_min: perDay((h) => Math.min(...h.map((x) => x.temp))),
      precipitation_sum: perDay((h) => h.reduce((sum, x) => sum + x.rain, 0)), precipitation_probability_max: perDay((h) => Math.max(...h.map((x) => x.prob))),
      wind_gusts_10m_max: perDay((h) => Math.max(...h.map((x) => x.gust))), uv_index_max: new Array(8).fill(6),
      sunrise: perDay((_, d) => seconds(at(d * 24 + 5))), sunset: perDay((_, d) => seconds(at(d * 24 + 21))), ...days,
    },
  };
}

/**
 * Dieselbe Antwort, dazu die Werte der anderen Modelle. hour(i, id) liefert, worin sich ein Modell in der Stunde ab i Stunden
 * nach Mitternacht vom Ausgangsmodell unterscheidet, null für „rechnet nicht so weit“.
 */
export function withModels(raw, hour = () => ({})) {
  const { hourly } = raw;
  const models = { time: hourly.time };
  for (const id of MODEL_IDS) {
    const all = hourly.time.map((_, i) => hour(i - 24, id));
    const column = (key, values) => { models[`${key}_${id}`] = values; };
    const now = (key, name, scale = 1) => column(key, all.map((h, i) => (h ? (h[name] == null ? hourly[key][i] : h[name] * scale) : null)));
    const before = (key, name) => column(key, all.map((_, i) => (i && all[i - 1] ? all[i - 1][name] ?? hourly[key][i] : null)));
    now('temperature_2m', 'temp');
    now('cloud_cover', 'cloud', 100);
    now('wind_speed_10m', 'wind');
    before('precipitation', 'rain');
    before('weather_code', 'code');
    before('wind_gusts_10m', 'gust');
  }
  return { ...raw, models };
}

/** Schritte zu je 5 Minuten für nowcast(). rate(Minute) in mm pro Stunde */
export const steps = (now, rate, { from = -10, to = 120 } = {}) => Array.from({ length: (to - from) / 5 }, (_, i) => {
  const minute = from + i * 5;
  return { from: now + minute * 60000, to: now + (minute + 5) * 60000, rate: rate(minute) };
});

/** Kontrast zweier Farben (#rrggbb) nach WCAG, von 1 bis 21 */
export function contrast(a, b) {
  const [low, high] = [a, b].map((hex) => {
    const [red, green, blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05;
  }).sort((x, y) => x - y);
  return high / low;
}
