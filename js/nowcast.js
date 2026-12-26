/*
 * Regen in den nächsten zwei Stunden, aus dem Radar genau am Ort (alle 5 Minuten ein Wert)
 * oder ersatzweise aus der Vorhersage von Open-Meteo (alle 15 Minuten).
 *
 * Eingabe: steps = [{ from, to, rate }], Zeiten in Millisekunden, rate in mm pro Stunde.
 */
import { fallCode, fallOf, isIce, isSnow, isWet } from './codes.js';
import { clock, dayOffset, hourOf } from './format.js';

const MINUTE = 60000;
export const SPAN = 120 * MINUTE;
const WET = 0.2; // darunter kommt meist nichts am Boden an

/** Zusammenhängende Regenzeiten. Kurze Pausen zählen nicht, einzelne Tröpfchen auch nicht. */
export function rainBlocks(steps) {
  const blocks = [];
  for (const step of steps) {
    if (step.rate < WET) continue;
    const last = blocks.at(-1);
    if (last && step.from - last.to < 15 * MINUTE) {
      last.to = step.to;
      last.peak = Math.max(last.peak, step.rate);
    } else {
      blocks.push({ from: step.from, to: step.to, peak: step.rate });
    }
  }
  return blocks.filter((b) => b.to - b.from >= 10 * MINUTE || b.peak >= 1);
}

const NAMES = {
  rain: [[2.5, 'Leichter Regen'], [10, 'Regen'], [50, 'Starker Regen'], [Infinity, 'Sehr starker Regen']],
  snow: [[1, 'Leichter Schneefall'], [5, 'Schneefall'], [Infinity, 'Starker Schneefall']],
  ice: [[Infinity, 'Gefrierender Regen']],
};
export const rainName = (peak, kind = 'rain') => NAMES[kind].find(([limit]) => peak < limit)[1];

const toFive = (ms) => Math.round(ms / (5 * MINUTE)) * 5 * MINUTE;

/**
 * Satz für die nächsten zwei Stunden. kind: 'rain' | 'snow' | 'ice'
 * next: nächste Regenzeit laut Stundenvorhersage ({ from, to } oder null). Schließt sie an, reicht der Satz bis zu ihrem Ende.
 * hedge: Satzanfang für den Fall, dass kein Regen in Sicht ist, „Kein Regen“ aber zu viel behauptet wäre (siehe hedgeFor)
 * Rückgabe: { text, more, wet, hedged, dryFrom, steps } oder null, wenn die Daten nicht weit genug reichen.
 */
export function nowcast(steps, now, zone, kind = 'rain', next = null, hedge = null) {
  const ahead = steps.filter((s) => s.to > now && s.from < now + SPAN);
  const end = ahead.at(-1)?.to ?? 0;
  if (end - now < 60 * MINUTE) return null;
  const span = end - now >= 100 * MINUTE ? 'in den nächsten 2 Stunden' : `bis ${clock(toFive(end), zone)} Uhr`;
  const [first, second] = rainBlocks(ahead);
  if (!first) return { text: `${hedge ?? (kind === 'snow' ? 'Kein Schnee' : 'Kein Regen')} ${span}`, more: '', wet: false, hedged: Boolean(hedge), dryFrom: now, steps: ahead };

  const at = (ms) => `etwa ${clock(toFive(ms), zone)} Uhr`;
  const last = second ?? first;
  const joined = next && last.to >= end - 35 * MINUTE && next.from <= end + 45 * MINUTE;
  const open = !joined && last.to >= end - 5 * MINUTE; // hört in den zwei Stunden nicht auf, weiter reicht der Blick nicht
  const until = joined ? `${dayOffset(next.to, zone, now) === 0 ? '' : 'morgen '}etwa ${hourOf(next.to, zone)} Uhr` : at(first.to);
  const name = rainName(Math.max(first.peak, joined && second ? second.peak : 0), kind);
  const result = (text, more = '') => ({ text, more, wet: true, dryFrom: joined ? next.to : last.to, steps: ahead });

  const already = first.from <= now + 4 * MINUTE;
  if (joined || !second) {
    if (open) return result(already ? `${name}, auch ${span}` : `${name} ab ${at(first.from)}`);
    return result(already ? `${name} bis ${until}` : `${name} von ${clock(toFive(first.from), zone)} bis ${until}`);
  }
  const again = `Ab ${at(second.from)} ${kind === 'snow' ? 'schneit' : 'regnet'} es wieder.`;
  return result(already ? `${name} bis ${until}` : `${name} von ${clock(toFive(first.from), zone)} bis ${until}`, again);
}

/** 'rain', 'snow' oder 'ice': was in den nächsten zwei Stunden fallen würde */
export function fallKind(data, now) {
  const soon = data.hours.filter((h) => h.time > now - 60 * MINUTE && h.time < now + SPAN);
  if (soon.some((h) => isIce(h.code))) return 'ice';
  if (soon.some((h) => isSnow(h.code))) return 'snow';
  return soon[0]?.temp <= 0.5 && !soon.some((h) => isWet(h.code)) ? 'snow' : 'rain';
}

/**
 * Nieselregen aus tiefen Wolken fällt unter dem Radar durch. Unter 10° und wenn die meisten Modelle Regen melden, fällt in
 * sechs von zehn Fällen etwas, obwohl das Radar nichts zeigt. Ist es wärmer, stimmt das Radar.
 */
const slipsThrough = (hour) => hour?.prob >= 60 && hour.temp < 10;

const HEDGE = { rain: 'Höchstens etwas Niesel', snow: 'Höchstens etwas Schnee', ice: 'Vielleicht Glatteis' };
/** Satzanfang, wenn trotz leerem Radar etwas fallen kann, sonst null. Ohne Radar zählt nur, was die Modelle sagen. */
export function hedgeFor(data, now, kind, hasRadar) {
  const soon = data.hours.filter((h) => h.time > now - 60 * MINUTE && h.time < now + SPAN);
  if (hasRadar) return soon.some(slipsThrough) ? HEDGE[kind] : null;
  return soon.some((h) => h.prob >= 60) ? `Vielleicht ${kind === 'snow' ? 'Schnee' : 'Regen'}` : null;
}

/**
 * Das Radar misst, ein Wettermodell rechnet nur. Widersprechen sie sich beim Regen im Moment, gilt das Radar:
 * So steht oben nie „Regen“, wenn es trocken ist, und umgekehrt. hour: Vorhersage für die laufende Stunde
 */
export function trustRadar(weather, steps, now, kind, hour = null) {
  const near = steps.filter((s) => s.to > now - 10 * MINUTE && s.from < now + 5 * MINUTE);
  if (!near.length) return weather;
  const rate = near.reduce((sum, s) => sum + s.rate, 0) / near.length;
  const fall = fallOf(weather.code);
  if (rate < 0.1 && fall) {
    if (slipsThrough(hour)) return { ...weather, rain: 0.1, code: fallCode(kind === 'rain' ? 'drizzle' : kind, 0.1) };
    return { ...weather, rain: 0, code: weather.cloud > 0.85 ? 3 : 2 };
  }
  if (!fall) return rate < 0.3 ? weather : { ...weather, rain: rate, code: fallCode(kind, rate), cloud: Math.max(weather.cloud, 0.9) };
  if (fall === 'storm') return { ...weather, rain: rate };
  return { ...weather, rain: rate, code: fallCode(fall === 'drizzle' && rate >= 1 ? 'rain' : fall, rate) };
}
