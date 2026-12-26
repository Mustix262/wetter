/*
 * Die Zusammenfassung unter der Landschaft: eine Überschrift für die nächsten zwei Stunden und dazu
 * höchstens zwei Sätze, was danach beim Niederschlag und bei Wind oder Temperatur wichtig ist.
 */
import { isIce, isSnow } from './codes.js';
import { HOUR, capital, dayOffset, hourOf, num, partOfDay } from './format.js';
import { SPAN, fallKind, hedgeFor, nowcast } from './nowcast.js';
import { daysFrom } from './weather.js';

/** wet kommt aus mix.js. Fehlen die anderen Modelle, entscheiden Menge und Risiko. */
const isRainy = (h) => h.wet ?? (h.rain >= 0.4 || (h.rain >= 0.1 && (h.prob ?? 100) >= 40));

/** Erste Regenzeit in den Stunden zwischen from und to. Eine einzelne trockene Stunde gilt nicht als Ende. */
export function nextRain(data, from, to) {
  const hours = data.hours.filter((h) => h.time >= from && h.time < to);
  const start = hours.findIndex(isRainy);
  if (start < 0) return null;
  let end = start;
  while (end + 1 < hours.length && (isRainy(hours[end + 1]) || (hours[end + 2] && isRainy(hours[end + 2])))) end++;
  const block = hours.slice(start, end + 1);
  return {
    from: block[0].time,
    to: block.at(-1).time + HOUR,
    sum: block.reduce((total, h) => total + h.rain, 0),
    prob: Math.max(...block.map((h) => h.prob ?? 100)),
    snow: isSnow(block[0].code),
    ice: isIce(block[0].code),
  };
}

function rainSentence(data, now, soon) {
  const { zone } = data;
  const from = Math.max(now + SPAN - HOUR / 2, soon?.dryFrom ?? 0);
  const next = nextRain(data, from, now + 24 * HOUR);
  if (!next) {
    const known = (data.hours.at(-1)?.time ?? 0) + HOUR >= now + 24 * HOUR; // sonst sind die gespeicherten Daten zu alt für diese Aussage
    return !known ? '' : soon?.wet || soon?.hedged ? 'Danach bleibt es trocken.' : 'Es bleibt 24 Stunden trocken.';
  }
  const what = next.ice ? 'gefrierender Regen' : `${next.sum < 1 ? 'etwas ' : ''}${next.snow ? 'Schnee' : 'Regen'}`;
  const hour = hourOf(next.from, zone);
  const day = hour >= 23 || hour < 5 ? 'in der Nacht ' : dayOffset(next.from, zone, now) === 1 ? 'morgen ' : '';
  return `${capital(`${day}ab etwa ${hour} Uhr`)} ${next.prob < 55 ? 'vielleicht ' : ''}${soon?.wet ? 'wieder ' : ''}${what}.`;
}

const GUSTS = [[65, 'Windböen'], [90, 'Sturmböen'], [105, 'schwere Sturmböen'], [118, 'orkanartige Böen'], [Infinity, 'Orkanböen']];

/** Das Auffälligste der nächsten 24 Stunden: Sturm, Frost, Hitze oder ein Temperatursprung */
function notable(data, now, current) {
  const { zone } = data;
  const { yesterday, days: [today, tomorrow] } = daysFrom(data, now);
  const soon = data.hours.filter((h) => h.time > now - HOUR && h.time < now + 24 * HOUR);
  if (!soon.length || !today) return '';

  const windy = soon.reduce((a, b) => ((b.gust ?? 0) > (a.gust ?? 0) ? b : a));
  if (windy.gust >= 55) {
    const when = windy.time <= now ? 'jetzt' : partOfDay(windy.time, zone, now);
    return `${capital(when)} ${GUSTS.find(([limit]) => windy.gust < limit)[1]} bis ${num(windy.gust)} km/h.`;
  }
  const coldest = soon.filter((h) => h.time < now + 18 * HOUR).reduce((a, b) => (b.temp < a.temp ? b : a));
  if (coldest.temp <= -0.5 && current.temp > 0.5) return `${capital(partOfDay(coldest.time, zone, now))} Frost bis ${num(coldest.temp)}°.`;
  if (today.max >= 30 && current.temp < today.max - 1.5 && hourOf(now, zone) < 15) return `Heute wird es heiß, bis ${num(today.max)}°.`;

  const apart = (a, b) => Math.round(Math.abs(a.max - b.max));
  const word = (a, b) => (a.max > b.max ? 'wärmer' : 'kälter');
  if (tomorrow && apart(tomorrow, today) >= 4) return `Morgen wird es ${apart(tomorrow, today)} Grad ${word(tomorrow, today)}.`;
  if (yesterday && hourOf(now, zone) < 15 && apart(today, yesterday) >= 4) return `Heute ${apart(today, yesterday)} Grad ${word(today, yesterday)} als gestern.`;
  return '';
}

/**
 * radar: Schritte aus dem Radar am Ort oder null (dann zählt die Vorhersage in Viertelstunden)
 * Rückgabe: { title, text, wet, steps }
 */
export function outlook(data, now, { current, radar = null }) {
  const kind = fallKind(data, now);
  const next = nextRain(data, now + SPAN - HOUR / 2, now + 24 * HOUR);
  const say = (steps, hasRadar) => nowcast(steps, now, data.zone, kind, next, hedgeFor(data, now, kind, hasRadar));
  const soon = (radar && say(radar, true)) ?? say(data.quarters, false);
  const sentences = [soon?.more || rainSentence(data, now, soon), notable(data, now, current)];
  return { title: soon?.text ?? 'Aussichten', text: sentences.filter(Boolean).join(' '), wet: soon?.wet ?? false, steps: soon?.steps ?? [] };
}
