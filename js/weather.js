/*
 * Macht aus der Antwort von Open-Meteo die Daten, mit denen der Rest der App arbeitet.
 * Alle Zeiten sind danach Millisekunden (wie Date.now()).
 */
import { isFog, isWet, skyCode } from './codes.js';
import { HOUR } from './format.js';
import { awake, between, mix, rainRisk } from './mix.js';

/* ---------- Antwort umformen ---------- */

const ms = (seconds) => seconds * 1000;
const share = (percent) => (percent ?? 0) / 100;

/**
 * Das Modell des Wetterdienstes meldet viermal so oft Nebel, wie es ihn gibt. Rechnet ein zweites Modell mit guter Sicht
 * (visibility in Metern), wird daraus normales Wetter.
 */
const trustFog = (code, visibility, cloud) => (isFog(code) && visibility > 8000 ? skyCode(share(cloud)) : code);

function readHours(h) {
  // Mengen und Böen gelten bei Open-Meteo für die Stunde DAVOR. Hier gehören sie zur Stunde, die mit time beginnt.
  return h.time.slice(0, -1).map((time, i) => ({
    time: ms(time),
    temp: h.temperature_2m[i],
    feels: h.apparent_temperature[i],
    cloud: share(h.cloud_cover[i]),
    wind: h.wind_speed_10m[i],
    windFrom: h.wind_direction_10m[i],
    pressure: h.pressure_msl[i],
    snowDepth: h.snow_depth?.[i] ?? 0,
    isDay: Boolean(h.is_day[i]),
    code: trustFog(h.weather_code[i + 1], h.visibility?.[i + 1], h.cloud_cover[i]),
    rain: h.precipitation[i + 1] ?? 0,
    prob: h.precipitation_probability[i + 1],
    gust: h.wind_gusts_10m[i + 1],
  })).filter((hour) => hour.temp != null && hour.code != null);
}

function readDays(d) {
  return d.time.map((time, i) => ({
    time: ms(time),
    code: d.weather_code[i],
    max: d.temperature_2m_max[i],
    min: d.temperature_2m_min[i],
    rain: d.precipitation_sum[i] ?? 0,
    prob: d.precipitation_probability_max[i],
    gust: d.wind_gusts_10m_max[i],
    uv: d.uv_index_max[i],
    sunrise: ms(d.sunrise[i]),
    sunset: ms(d.sunset[i]),
  })).filter((day) => day.max != null && day.min != null);
}

/** Vollständigkeit prüfen und umformen. Wirft einen Fehler, wenn die Antwort nicht zu gebrauchen ist. */
export function readForecast(raw) {
  if (!raw?.current || !raw.hourly?.time?.length || !raw.daily?.time?.length) throw new Error('Wetterdaten unvollständig');
  const c = raw.current;
  const data = {
    zone: raw.timezone,
    current: {
      time: ms(c.time),
      temp: c.temperature_2m,
      feels: c.apparent_temperature,
      humidity: c.relative_humidity_2m,
      dew: c.dew_point_2m,
      code: trustFog(c.weather_code, c.visibility, c.cloud_cover),
      isDay: Boolean(c.is_day),
      cloud: share(c.cloud_cover),
      pressure: c.pressure_msl,
      wind: c.wind_speed_10m,
      windFrom: c.wind_direction_10m,
      gust: c.wind_gusts_10m,
      rain: (c.precipitation ?? 0) * (3600 / (c.interval || 900)), // Menge der letzten Viertelstunde → mm pro Stunde
    },
    hours: readHours(raw.hourly),
    days: readDays(raw.daily),
    quarters: (raw.minutely_15?.time ?? []).map((time, i) => ({ from: ms(time) - 900000, to: ms(time), rate: (raw.minutely_15.precipitation[i] ?? 0) * 4 })),
  };
  return raw.models ? mix(data, raw.models) : data;
}

/**
 * Das Wetter eines Zeitraums in einer Nummer. Niederschlag geht vor, aber nur, wenn er der Rede wert ist:
 * Drei Tropfen am frühen Morgen machen aus einem sonnigen Tag keinen Regentag. risk: Regenrisiko des Zeitraums, falls bekannt
 */
export function mainCode(hours, risk = null) {
  if (!hours.length) return null;
  const wet = hours.filter((h) => isWet(h.code));
  const sum = wet.reduce((total, h) => total + h.rain, 0);
  const prob = Math.max(0, ...wet.map((h) => h.prob ?? 100));
  if (wet.length && (risk == null ? sum >= 0.5 || prob >= 40 : risk >= 50)) return Math.max(...wet.map((h) => h.code));
  const dry = hours.map((h) => h.code).filter((code) => !isWet(code)).sort((a, b) => a - b);
  return dry.length ? dry[Math.floor(dry.length / 2)] : wet[0].code;
}

/* ---------- Blick auf einen Zeitpunkt ---------- */

/** Stundenwerte zu einem Zeitpunkt; Temperatur und Wind dazwischen gemittelt. */
export function hourAt(data, time) {
  const i = data.hours.findIndex((h) => time >= h.time && time < h.time + HOUR);
  if (i < 0) return null;
  const [a, b] = [data.hours[i], data.hours[i + 1] ?? data.hours[i]];
  const t = (time - a.time) / HOUR;
  return { ...a, temp: between(a.temp, b.temp, t), feels: between(a.feels, b.feels, t), wind: between(a.wind, b.wind, t), pressure: between(a.pressure, b.pressure, t) };
}

/**
 * Das Wetter jetzt. Sind die gemessenen Werte älter als eine Dreiviertelstunde (Handy war offline),
 * gilt die Vorhersage für die laufende Stunde. So steht nie altes Wetter unter „jetzt“.
 */
export function currentWeather(data, now) {
  const hour = hourAt(data, now);
  if (now - data.current.time < 45 * 60000 || !hour) return { ...data.current, snowDepth: hour?.snowDepth ?? 0, measured: true };
  return { humidity: null, dew: null, ...hour, time: now, measured: false };
}

export const hoursOfDay = (data, day) => {
  const next = data.days[data.days.indexOf(day) + 1];
  return data.hours.filter((h) => h.time >= day.time && h.time < (next?.time ?? day.time + 24 * HOUR));
};

/**
 * Tage ab heute mit code und prob für die hellen Stunden (6 bis 22 Uhr), rest = Regenmenge, die noch kommt,
 * nightly = es regnet nur davor oder danach. Für heute zählen nur die Stunden, die noch vor uns liegen.
 * yesterday dient dem Vergleich „kälter als gestern“.
 */
export function daysFrom(data, now) {
  const today = Math.max(0, data.days.findLastIndex((d) => d.time <= now));
  const days = data.days.slice(today, today + 7).map((day) => {
    const all = hoursOfDay(data, day);
    const hours = all.filter((h) => h.time + HOUR > now);
    const light = awake(hours, day);
    const counted = light.length ? light : hours;
    const probs = counted.map((h) => h.prob).filter((p) => p != null);
    const risk = rainRisk(counted, data.current.time);
    return { ...day, code: mainCode(counted, risk) ?? day.code, prob: risk ?? (probs.length ? Math.max(...probs) : day.prob), rest: hours.reduce((sum, h) => sum + h.rain, 0), nightly: awake(all, day).every((h) => h.rain < 0.1) };
  });
  return { yesterday: data.days[today - 1] ?? null, days };
}
export const hoursFrom = (data, now, count = 24) => {
  const start = data.hours.findIndex((h) => now < h.time + HOUR);
  return start < 0 ? [] : data.hours.slice(start, start + count);
};

/** Luftdruck der letzten drei Stunden: 'steigt', 'fällt' oder 'gleichbleibend' (null, wenn Daten fehlen). */
export function pressureTrend(data, now) {
  const [then, today] = [hourAt(data, now - 3 * HOUR), hourAt(data, now)];
  if (then?.pressure == null || today?.pressure == null) return null;
  const change = today.pressure - then.pressure;
  return change >= 1 ? 'steigt' : change <= -1 ? 'fällt' : 'gleichbleibend';
}

const UV = [[3, 'niedrig'], [6, 'mäßig'], [8, 'hoch'], [11, 'sehr hoch'], [Infinity, 'extrem']];
export const uvName = (value) => UV.find(([limit]) => Math.round(value) < limit)[1];
