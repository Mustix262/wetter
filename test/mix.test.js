import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_IDS, rainRisk } from '../js/mix.js';
import { daysFrom, hoursOfDay, readForecast } from '../js/weather.js';
import { at, rawForecast, withModels } from './helpers.js';

const NOW = at(12);
const read = (own, others) => readForecast(withModels(rawForecast({ now: NOW, ...own }), others));
const hourOf = (data, h) => data.hours.find((x) => x.time === at(h));
const about = (actual, expected, off = 0.05) => assert.ok(Math.abs(actual - expected) <= off, `${actual} statt ${expected}`);
const day = (h) => 15 + 6 * Math.sin(((h - 9) / 12) * Math.PI); // kalt um 3 Uhr, warm um 15 Uhr

test('Ohne die anderen Modelle bleibt die Vorhersage, wie sie ist', () => {
  const raw = rawForecast({ now: NOW });
  assert.deepEqual(readForecast({ ...raw, models: null }), readForecast(raw));
  const empty = { time: raw.hourly.time, temperature_2m_ecmwf_ifs: raw.hourly.time.map(() => null) };
  assert.deepEqual(readForecast({ ...raw, models: empty }), readForecast(raw));
  assert.equal(readForecast(raw).mixed, undefined);
});

test('Temperatur: jetzt zählt das eigene Modell, nach acht Stunden das Mittel aller', () => {
  const data = read({}, () => ({ temp: 19 }));
  assert.equal(hourOf(data, 12).temp, 15);
  assert.equal(hourOf(data, -5).temp, 15, 'gestern bleibt gestern');
  about(hourOf(data, 16).temp, 16.5, 0.2);
  about(hourOf(data, 60).temp, 18);
  about(hourOf(data, 60).feels, 17, 0.05);
  assert.equal(data.mixed, true);
});

test('Ein Modell allein zieht das Mittel nur ein Stück mit', () => {
  const data = read({}, (h, id) => ({ temp: id === 'cmc_gem_seamless' ? 25 : 15 }));
  about(hourOf(data, 60).temp, 16, 0.1);
});

test('Höchst- und Tiefstwert der Tage kommen aus den gemischten Stunden', () => {
  const data = read({ hour: (h) => ({ temp: day(h) }) }, (h) => ({ temp: day(h) + 4 }));
  const [today, , later] = daysFrom(data, NOW).days;
  assert.equal(today.max > 21, true);
  assert.equal(later.max, Math.max(...hoursOfDay(data, data.days[3]).map((h) => h.temp)));
  about(later.max - later.min, 12 * 1.06, 0.15);
});

test('Das Modell mit Sechs-Stunden-Schritten bügelt den Tagesgang nicht glatt', () => {
  // So liefert Open-Meteo dieses Modell: zwischen 2, 8, 14 und 20 Uhr gerade Linien, die Spitze um 15 Uhr fehlt
  const straight = (h) => { const a = Math.floor((h - 2) / 6) * 6 + 2; return day(a) + ((day(a + 6) - day(a)) * (h - a)) / 6; };
  const data = read({ hour: (h) => ({ temp: day(h) }) }, (h, id) => (id === 'ecmwf_aifs025_single' ? { temp: straight(h) } : {}));
  for (const h of [51, 57, 63, 69]) about(hourOf(data, h).temp, 15 + (day(h) - 15) * 1.06, 0.03);
});

test('Endet ein Modell früher, springt die Temperatur nicht', () => {
  const data = read({}, (h, id) => (id === 'meteofrance_seamless' && h > 80 ? null : { temp: id === 'meteofrance_seamless' ? 27 : 15 }));
  const temps = data.hours.filter((h) => h.time > at(60)).map((h) => h.temp);
  assert.ok(temps[0] > 15.5);
  assert.ok(temps.slice(1).every((t, i) => Math.abs(t - temps[i]) < 0.2));
  about(temps.at(-1), 15);
});

const RAIN = { rain: 1.2, code: 63 };
const rainFrom = (count, hours, fall = RAIN) => (h, id) => (hours.includes(h) && MODEL_IDS.indexOf(id) < count ? fall : { rain: 0, code: 3 });

test('Regen: Das Risiko ist der Anteil der Modelle, die ihn melden', () => {
  const alone = hourOf(read({ hour: (h) => (h === 40 ? { ...RAIN, prob: 88 } : {}) }, rainFrom(0, [40])), 40);
  about(alone.prob, 15, 2);
  assert.deepEqual([alone.wet, alone.rain, alone.code], [false, 0, 0], 'einer gegen fünf: kein Regen in der Vorhersage');

  const four = hourOf(read({ hour: (h) => (h === 40 ? { rain: 0.6, code: 61 } : {}) }, rainFrom(3, [40])), 40);
  about(four.prob, 61, 3);
  assert.deepEqual([four.wet, four.code], [true, 61]);
  about(four.rain, (0.6 + 3 * 1.2) / 4);

  const others = hourOf(read({}, rainFrom(5, [40])), 40);
  assert.deepEqual([others.wet, others.code], [true, 61], 'das eigene Modell wird überstimmt');
  about(hourOf(read({}, rainFrom(5, [40], { rain: 0.1, code: 61 })), 40).prob, 16, 2);
});

test('Je weiter voraus, desto vorsichtiger', () => {
  const all = read({ hour: () => RAIN }, () => RAIN);
  const probs = [13, 36, 60, 84, 132].map((h) => hourOf(all, h).prob);
  assert.deepEqual(probs.map(Math.round), [96, 96, 84, 82, 70]);
});

test('Regentag, an dem keine Stunde herausragt: die wahrscheinlichsten stehen für den Regen', () => {
  // Vier der sechs Modelle melden je 2 mm, je zwei einig über die Stunde
  const showers = (h, id) => ((h === 34 && MODEL_IDS.indexOf(id) < 2) || (h === 38 && MODEL_IDS.indexOf(id) >= 3) ? { rain: 2, code: 80 } : { rain: 0, code: 2 });
  const data = read({}, showers);
  const tomorrow = daysFrom(data, NOW).days[1];
  about(tomorrow.prob, 63, 3);
  assert.equal(tomorrow.code >= 51, true);
  assert.deepEqual(data.hours.filter((h) => h.wet).map((h) => (h.time - at(0)) / 3600000), [34]);
});

test('Regen, der sich dünn über den ganzen Tag verteilt: Ab 50 Prozent steht immer Regen da', () => {
  const data = read({ hour: () => ({ rain: 0.1, code: 51 }) }, () => ({ rain: 0.1, code: 61 }));
  const day = daysFrom(data, NOW).days[4];
  assert.ok(Math.max(...hoursOfDay(data, data.days[5]).map((h) => h.prob)) < 20, 'keine Stunde ragt heraus');
  assert.deepEqual([day.prob >= 50, day.code >= 51, day.rain > 0], [true, true, true]);
});

test('Ein trüber Tag mit etwas Risiko bleibt trocken und nennt das Risiko', () => {
  const data = read({ hour: () => ({ code: 3, cloud: 1 }) }, (h, id) => ({ cloud: 1, ...(h === 38 && id === 'ecmwf_ifs' ? RAIN : { rain: 0, code: 3 }) }));
  const tomorrow = daysFrom(data, NOW).days[1];
  assert.deepEqual([tomorrow.code, tomorrow.rain], [3, 0]);
  about(tomorrow.prob, 16, 1);
});

test('Der Tag nennt nie weniger Risiko als seine nasseste Stunde', () => {
  // Alle sind sich über einen kurzen, leichten Schauer einig: zusammen nur ein halber Millimeter, aber ziemlich sicher
  const data = read({ hour: (h) => (h === 40 ? { rain: 0.5, code: 80 } : {}) }, rainFrom(5, [40], { rain: 0.5, code: 61 }));
  const tomorrow = daysFrom(data, NOW).days[1];
  assert.equal(tomorrow.prob, hourOf(data, 40).prob);
  assert.deepEqual([tomorrow.prob > 90, tomorrow.code], [true, 80]);

  // Spät am Abend zählt nur noch der Rest des Tages
  const late = at(21.5);
  const evening = readForecast(withModels(rawForecast({ now: late, hour: () => ({ rain: 0.6, code: 61 }) }), () => ({ rain: 0.6, code: 61 })));
  const [today] = daysFrom(evening, late).days;
  assert.deepEqual([Math.round(today.prob), today.code], [96, 61]);
});

test('Schnee, wenn die meisten nassen Modelle Schnee melden und das eigene nichts sieht', () => {
  const kind = (own, code, count = 5) => hourOf(read({ hour: (h) => (h === 40 && own ? { rain: 0.8, code: own } : {}) }, rainFrom(count, [40], { rain: 0.8, code })), 40).code;
  assert.deepEqual([kind(null, 73), kind(null, 61), kind(71, 61), kind(66, 61), kind(95, 61), kind(80, 61)], [71, 61, 71, 66, 95, 80]);
});

test('Himmel: Mittel der Modelle, nur im Einklang ganz blau oder ganz grau', () => {
  const sky = (own, others) => { const h = hourOf(read({ hour: () => ({ cloud: own, code: own < 0.2 ? 0 : 3 }) }, () => ({ cloud: others })), 40); return h.code; };
  assert.deepEqual([sky(0, 0), sky(1, 1), sky(0.1, 1), sky(1, 0.3), sky(0.9, 0.1)], [0, 3, 3, 1, 1]);
  assert.equal(hourOf(read({ hour: () => ({ code: 45, cloud: 1 }) }, () => ({ cloud: 1, code: 3 })), 40).code, 45, 'Nebel kennt nur das eigene Modell');
});

test('Wind: Mittel aller Modelle. Böen: aus den drei Modellen, die sie gut vorhersagen, aber nie weniger als im eigenen', () => {
  const data = read({}, (h, id) => ({ wind: 16, gust: id === 'meteofrance_seamless' || id === 'cmc_gem_seamless' ? 50 : 300 }));
  about(hourOf(data, 40).wind, 15);
  about(hourOf(data, 40).gust, ((20 + 50 + 50) / 3) * 1.06);
  assert.deepEqual([hourOf(data, 12).wind, hourOf(data, 12).gust], [10, 20], 'in der laufenden Stunde gilt das eigene Modell');
  about(data.days[2].gust, 42.4);
  about(hourOf(read({}, () => ({ gust: 5 })), 40).gust, 20);
  about(hourOf(data, -5).gust, 20);
});

test('Sind sich die Modelle beim Höchstwert uneinig, steht der Zweifel dabei', () => {
  const doubts = (spread) => read({}, (h, id) => ({ temp: 15 + spread * (MODEL_IDS.indexOf(id) - 2) })).days.map((d) => d.doubt);
  const [yesterday, today, tomorrow] = doubts(0);
  assert.deepEqual([yesterday, today], [0, 0], 'was heute war, ist nicht mehr unsicher');
  assert.ok(tomorrow > 0.5 && tomorrow < 1);
  assert.ok(doubts(0)[7] > tomorrow, 'weiter voraus wird es unsicherer');
  assert.ok(doubts(3)[3] > 3 && doubts(1)[3] < 2);
});

test('Lücken und winzige negative Mengen bringen nichts durcheinander', () => {
  const data = read({ hour: (h) => ({ rain: h % 7 ? 0 : 0.3 }) }, (h, id) => (h % 5 === 0 || (id === 'ncep_gfs_seamless' && h > 50) ? null : { rain: -0.02, temp: 10 + (h % 3) }));
  for (const h of data.hours) assert.ok([h.temp, h.feels, h.cloud, h.rain, h.wind, h.gust].every(Number.isFinite) && h.rain >= 0 && h.cloud >= 0 && h.cloud <= 1, JSON.stringify(h));
  for (const d of daysFrom(data, NOW).days) assert.ok([d.max, d.min, d.gust, d.rain, d.prob, d.rest, d.doubt].every(Number.isFinite), JSON.stringify(d));
});

test('Regenrisiko gibt es nur, wenn mehrere Modelle da sind', () => {
  const data = read({}, rainFrom(5, [40]));
  assert.equal(rainRisk([], NOW), null);
  assert.equal(rainRisk(readForecast(rawForecast()).hours, NOW), null);
  about(rainRisk([hourOf(data, 40)], NOW), 78, 1);
});
