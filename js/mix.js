/*
 * Macht aus den Vorhersagen mehrerer Wettermodelle eine.
 *
 * Jedes Modell irrt, aber jedes anders. Ein gewichtetes Mittel liegt deshalb näher am wirklichen Wetter als das beste
 * einzelne Modell. Beim Regen zählt, wie viele Modelle ihn melden: Daraus wird ein Risiko, das hält, was es verspricht.
 *
 * Ausgangspunkt ist die Vorhersage aus weather.js, in Deutschland das Modell des Deutschen Wetterdienstes. Die anderen
 * verschieben sie nur. Fehlen sie, bleibt sie, wie sie ist. Alle Zahlen hier sind an Messwerten geprüft, siehe README.
 */
import { fallCode, fallOf, isFog, isSnow, isWet, skyCode } from './codes.js';
import { HOUR } from './format.js';

const LEADS = [24, 48, 72, 120]; // so viele Stunden im Voraus gelten die vier Zahlen in jeder Liste, dazwischen wird gemittelt

const OWN = [25, 25, 21, 12]; // Gewicht des Ausgangsmodells bei der Temperatur
const MODELS = { // temp: Gewicht bei der Temperatur; sky, gusts: gut genug für Wolken, für Böen; step: rechnet nur alle so viele Stunden
  ecmwf_ifs: { temp: [15, 16, 18, 18], sky: true },
  ecmwf_aifs025_single: { temp: [30, 32, 36, 42], sky: true, step: 6 },
  meteofrance_seamless: { temp: [20, 9, 6, 0], sky: true, gusts: true },
  ncep_gfs_seamless: { temp: [4, 8, 10, 14] },
  cmc_gem_seamless: { temp: [6, 10, 9, 14], gusts: true },
};
export const MODEL_IDS = Object.keys(MODELS);

const HONEST = [0.96, 0.84, 0.82, 0.7]; // Von 100 gemeldeten Regenstunden kommen so viele. Weiter voraus weniger.
const HONEST_DAY = [0.96, 0.92, 0.92, 0.86]; // dasselbe für einen ganzen Tag
const WET = [0.35, 0.33, 0.3, 0.25]; // Ab diesem Risiko gilt eine Stunde als nass. So sind es am Ende so viele, wie es wirklich gibt.
const TAKEOVER = 8; // In den ersten Stunden ist das Modell des Wetterdienstes besser, danach zählt das Mittel
const FADE = 12; // Endet ein Modell früher, verliert es vorher langsam an Gewicht, sonst gäbe es einen Sprung

// Mitteln glättet: Es drückt Höchst- und Tiefstwerte zusammen, nimmt Böen die Spitze und macht aus Sonne und Wolken ein Einerlei
const STRETCH = 0.06;
const PEAKS = 1.06;
const CONTRAST = 1.4;

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const total = (list) => list.reduce((sum, v) => sum + v, 0);
const mean = (list) => total(list) / list.length;
const known = (list) => list.filter((v) => v != null);

/** Wert auf dem Weg von a nach b. Fehlt einer, gilt der andere. */
export const between = (a, b, t) => (a == null || b == null ? a ?? b : a + (b - a) * t);

/** Gewichtetes Mittel aus [Wert, Gewicht]. Fehlende Werte zählen nicht mit. */
function average(pairs) {
  const there = pairs.filter(([value]) => value != null);
  return total(there.map(([value, weight]) => value * weight)) / total(there.map(([, weight]) => weight));
}

/** Zahl aus einer Liste zu den Stunden im Voraus */
function graded(list, lead) {
  const i = LEADS.findIndex((l) => lead <= l);
  return i < 0 ? list.at(-1) : i ? between(list[i - 1], list[i], (lead - LEADS[i - 1]) / (LEADS[i] - LEADS[i - 1])) : list[0];
}

/** Wie viel zählt das Mittel gegenüber dem Ausgangsmodell? 0: nichts, 1: alles */
const trust = (lead) => clamp(lead / TAKEOVER, 0, 1);

function readModel(raw, id, hours) {
  const index = new Map(raw.time.map((time, i) => [time * 1000, i]));
  const column = (name, later = 0) => hours.map((h) => raw[`${name}_${id}`]?.[index.get(h.time) + later] ?? null);
  const gap = gapsOf(column('temperature_2m'), MODELS[id].step, hours);
  const last = gap.findLastIndex((g) => g != null);
  return {
    ...MODELS[id], gap, last,
    hold: hours.map((_, i) => (last === hours.length - 1 ? 1 : clamp((last - i) / FADE, 0, 1))),
    cloud: column('cloud_cover').map((percent) => percent && percent / 100),
    wind: column('wind_speed_10m'),
    // Mengen, Böen und Wetterlage stehen bei Open-Meteo eine Stunde später (siehe weather.js)
    gust: column('wind_gusts_10m', 1), rain: column('precipitation', 1), code: column('weather_code', 1),
  };
}

/** Je Modell ein Wert für den ganzen Zeitraum. Modelle mit Lücken fallen heraus. */
const perModel = (hours, key, sum) => (hours[0]?.[key] ?? []).map((_, m) => hours.map((h) => h[key]?.[m] ?? null)).filter((list) => !list.includes(null)).map(sum);

/* ---------- Temperatur ---------- */

/** Abstand eines Modells zum Ausgangsmodell. Rechnet es nur alle sechs Stunden, wird der Abstand dazwischen verbunden: So bleibt der Tagesgang. */
function gapsOf(temps, step, hours) {
  const gap = temps.map((t, i) => (t == null ? null : t - hours[i].temp));
  const fixed = gap.flatMap((g, i) => (g != null && hours[i].time % (step * HOUR) === 0 ? [i] : []));
  if (!step || !fixed.length) return gap;
  return gap.map((g, i) => {
    if (g == null) return null;
    const [a, b] = [fixed.findLast((k) => k <= i) ?? fixed[0], fixed.find((k) => k >= i) ?? fixed.at(-1)];
    return a === b ? gap[a] : between(gap[a], gap[b], (i - a) / (b - a));
  });
}

function mixTemperatures(hours, leads, models) {
  const mixed = hours.map((h, i) => {
    const shift = average([[0, graded(OWN, leads[i])], ...models.map((m) => [m.gap[i], graded(m.temp, leads[i]) * m.hold[i]])]);
    return h.temp + shift * trust(leads[i]);
  });
  return mixed.map((t, i) => {
    const from = clamp(i - 12, 0, Math.max(0, mixed.length - 24));
    return t + (t - mean(mixed.slice(from, from + 24))) * STRETCH * trust(leads[i]);
  });
}

/** So viele Grad kann der Höchstwert danebenliegen (in vier von fünf Fällen weniger). Je uneiniger die Modelle, desto mehr. */
function doubtOf(hours, days) {
  const highs = perModel(hours, 'temps', (list) => Math.max(...list));
  const middle = mean(highs);
  return 0.5 + 0.15 * days + 0.7 * Math.sqrt(mean(highs.map((t) => (t - middle) ** 2)));
}

/* ---------- Regen ---------- */

const falls = (mm) => mm >= 0.1; // weniger misst kein Regenmesser

/** Wie einig sind sich die Modelle? 0 bis 1. Ab der Menge enough zählt eine Stimme voll. */
const votes = (amounts, enough) => mean(amounts.map((mm) => clamp(mm / enough, 0, 1)));

/** Die Stunden von 6 bis 22 Uhr. Für sie gelten Symbol und Regenrisiko eines Tages. */
export const awake = (hours, day) => hours.filter((h) => h.time >= day.time + 6 * HOUR && h.time < day.time + 22 * HOUR);

/**
 * Risiko in Prozent, dass in diesen Stunden zusammen mindestens ein halber Millimeter fällt. Nie kleiner als das Risiko einer
 * einzelnen Stunde, sonst widerspräche der Tag seinem eigenen Verlauf. from: Zeit der Vorhersage. null: nur ein Modell da
 */
export function rainRisk(hours, from) {
  const sums = perModel(hours, 'amounts', total);
  if (sums.length < 2) return null;
  const risk = 100 * graded(HONEST_DAY, (mean(hours.map((h) => h.time)) - from) / HOUR) * votes(sums, 2);
  return Math.max(risk, ...hours.map((h) => h.prob));
}

/** Regen, Schauer, Schnee …: Das entscheidet das Ausgangsmodell. Sieht es keinen Niederschlag, die Mehrheit der anderen. */
function fallFrom(own, others) {
  const wet = others.filter(isWet);
  return fallOf(own) ?? (wet.filter(isSnow).length * 2 > wet.length ? 'snow' : 'rain');
}

/** Ein Regentag, aber keine Stunde ragt heraus: Dann stehen die wahrscheinlichsten für den Regen. */
function pickHours(hours, from) {
  if (hours.some((h) => h.wet) || !(rainRisk(hours, from) >= 50)) return;
  const count = Math.max(1, Math.round(total(hours.map((h) => h.prob)) / 100));
  hours.filter((h) => h.amounts.some(falls)).sort((a, b) => b.prob - a.prob).slice(0, count).forEach((h) => { h.wet = true; });
}

/* ---------- Alles zusammen ---------- */

/** data: Ergebnis von readForecast(), raw: Stundenwerte der anderen Modelle, so wie Open-Meteo sie liefert */
export function mix(data, raw) {
  const { current, days } = data;
  const models = MODEL_IDS.map((id) => readModel(raw, id, data.hours)).filter((m) => m.last >= 0);
  if (!models.length) return data;
  const leads = data.hours.map((h) => (h.time - current.time) / HOUR);
  const temps = mixTemperatures(data.hours, leads, models);

  const hours = data.hours.map((h, i) => {
    if (leads[i] <= -1) return { ...h }; // schon vorbei
    const all = (key, use = models) => average([[h[key], 1], ...use.map((m) => [m[key][i], m.hold[i]])]);
    const toward = (own, mixed) => between(own, mixed, trust(leads[i]));
    const amounts = [h.rain, ...models.map((m) => m.rain[i])];
    const risk = graded(HONEST, leads[i]) * votes(known(amounts), 0.5);
    return {
      ...h, amounts,
      temps: [h.temp, ...models.map((m) => m.gap[i] == null ? null : h.temp + m.gap[i])],
      temp: temps[i],
      feels: h.feels + temps[i] - h.temp,
      cloud: toward(h.cloud, clamp(0.5 + (all('cloud', models.filter((m) => m.sky)) - 0.5) * CONTRAST, 0, 1)),
      wind: toward(h.wind, all('wind')),
      gust: toward(h.gust, Math.max(h.gust, all('gust', models.filter((m) => m.gusts)) * PEAKS)), // alle rechnen Böen eher zu schwach
      fall: fallFrom(h.code, models.map((m) => m.code[i])),
      prob: 100 * risk,
      wet: risk >= graded(WET, leads[i]),
    };
  });
  const ofDay = days.map((day, d) => hours.filter((h) => h.time >= day.time && h.time < (days[d + 1]?.time ?? Infinity)));
  ofDay.forEach((list, d) => pickHours(awake(list, days[d]).filter((h) => h.amounts), current.time));

  for (const h of hours.filter((hour) => hour.amounts)) {
    h.rain = h.wet ? mean(h.amounts.filter(falls)) : 0;
    if (h.wet) h.code = fallCode(h.fall, h.rain);
    else if (!isFog(h.code)) h.code = skyCode(h.cloud);
  }

  return {
    ...data, hours, mixed: true,
    days: days.map((day, d) => {
      const list = ofDay[d];
      if (list.length < 22) return day;
      const [highest, lowest] = [Math.max, Math.min].map((most) => most(...list.map((h) => h.temp)));
      return {
        ...day, max: highest, min: lowest, gust: Math.max(...list.map((h) => h.gust)), rain: total(list.map((h) => h.rain)),
        doubt: day.time > current.time ? doubtOf(list, (day.time - current.time) / HOUR / 24 + 0.5) : 0,
      };
    }),
  };
}
