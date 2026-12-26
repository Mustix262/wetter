import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, fallCode, fallOf } from '../js/codes.js';
import { currentWeather, daysFrom, hourAt, hoursFrom, hoursOfDay, mainCode, pressureTrend, readForecast, uvName } from '../js/weather.js';
import { HOUR, at, rawForecast } from './helpers.js';

const read = (options) => readForecast(rawForecast(options));

test('Mengen gehören zur Stunde, in der sie fallen', () => {
  // Es regnet zwischen 15 und 16 Uhr. Open-Meteo meldet das unter „16 Uhr“ (Summe der Stunde davor).
  const raw = rawForecast({ hour: (h) => (h === 15 ? { rain: 2, prob: 80, code: 63 } : {}) });
  assert.equal(raw.hourly.precipitation[24 + 16], 2);
  const { hours } = readForecast(raw);
  const three = hours.find((h) => h.time === at(15));
  assert.deepEqual([three.rain, three.prob, three.code], [2, 80, 63]);
  assert.equal(hours.find((h) => h.time === at(16)).rain, 0);
});

test('Unbrauchbare Antworten werden abgelehnt statt halb angezeigt', () => {
  assert.throws(() => readForecast(null));
  assert.throws(() => readForecast({ error: true, reason: 'limit' }));
  assert.throws(() => readForecast({ ...rawForecast(), daily: { time: [] } }));
});

test('Lücken in den Daten: Stunden und Tage ohne Temperatur fallen weg', () => {
  const raw = rawForecast();
  raw.hourly.temperature_2m[30] = null;
  raw.daily.temperature_2m_max[7] = null;
  const data = readForecast(raw);
  assert.equal(data.hours.some((h) => h.temp == null), false);
  assert.equal(data.days.length, 7);
});

test('Frische Messwerte zeigen, alte nicht mehr als „jetzt“ ausgeben', () => {
  const data = read({ now: at(12), hour: (h) => ({ temp: h }), current: { temperature_2m: 12.7 } });
  assert.equal(currentWeather(data, at(12.5)).temp, 12.7);
  const later = currentWeather(data, at(17.5)); // Handy war fünf Stunden offline
  assert.equal(later.temp, 17.5);
  assert.equal(later.measured, false);
  assert.equal(later.humidity, null);
});

test('Zwischen zwei Stunden wird gemittelt', () => {
  const data = read({ hour: (h) => ({ temp: h * 2 }) });
  assert.equal(hourAt(data, at(10.25)).temp, 20.5);
  assert.equal(hourAt(data, at(999)), null);
});

test('Tage: heute zuerst, gestern getrennt, auch mit Daten vom Vortag', () => {
  const data = read({ hour: (h) => ({ temp: 10 + Math.floor(h / 24) }) });
  const now = daysFrom(data, at(12));
  assert.equal(now.days.length, 7);
  assert.equal(now.days[0].time, at(0));
  assert.equal(now.yesterday.max, 9);
  const tomorrow = daysFrom(data, at(25)); // Daten von gestern, inzwischen ist Mitternacht vorbei
  assert.equal(tomorrow.days[0].time, at(24));
  assert.equal(tomorrow.days.length, 6);
  assert.equal(tomorrow.yesterday.max, 10);
});

test('Heute zählt nur, was noch kommt: Regen vom Morgen macht den Abend nicht nass', () => {
  const data = read({ hour: (h) => (h === 6 || h === 7 ? { rain: 3, prob: 90, code: 63 } : {}) });
  assert.equal(daysFrom(data, at(5)).days[0].code, 63);
  const evening = daysFrom(data, at(18)).days[0];
  assert.equal(evening.code, 1);
  assert.equal(evening.prob, 0);
  assert.equal(evening.rest, 0);
  assert.equal(evening.rain, 6, 'die Tagessumme bleibt');
});

test('Ein paar Tropfen in der Nacht machen keinen Regentag', () => {
  const data = read({ hour: (h) => (h === 26 ? { rain: 0.1, prob: 20, code: 80 } : {}) });
  assert.equal(daysFrom(data, at(12)).days[1].code, 1);
});

test('Wetter eines Abschnitts: Niederschlag geht vor, wenn er der Rede wert ist, sonst die mittlere Bewölkung', () => {
  const h = (code, rain = 0, prob = 0) => ({ code, rain, prob });
  assert.equal(mainCode([h(3), h(61, 0.6, 70), h(3)]), 61);
  assert.equal(mainCode([h(0), h(80, 0.1, 10), h(1), h(2)]), 1);
  assert.equal(mainCode([h(95, 0.2, 60), h(3)]), 95);
  assert.equal(mainCode([h(0), h(3), h(3)]), 3);
  assert.equal(mainCode([h(51, 0.1, 10)]), 51, 'nur Niesel, nichts anderes');
  assert.equal(mainCode([]), null);
  assert.equal(mainCode([h(3), h(61, 0.6, 70)], 40), 3, 'ist das Risiko des ganzen Zeitraums bekannt, zählt nur das');
  assert.equal(mainCode([h(3), h(61, 0.3, 36)], 55), 61);
});

test('Nächste 24 Stunden beginnen mit der laufenden Stunde', () => {
  const data = read();
  const hours = hoursFrom(data, at(12.9), 25);
  assert.equal(hours[0].time, at(12));
  assert.equal(hours.length, 25);
  assert.deepEqual(hoursFrom(data, at(24 * 20)), []);
  assert.equal(hoursOfDay(data, data.days[1]).length, 24);
});

test('Luftdruck: Tendenz der letzten drei Stunden', () => {
  const trend = (change) => pressureTrend(read({ hour: (h) => ({ pressure: 1010 + h * change }) }), at(12));
  assert.equal(trend(1), 'steigt');
  assert.equal(trend(-1), 'fällt');
  assert.equal(trend(0.1), 'gleichbleibend');
  assert.equal(pressureTrend(read(), at(24 * 30)), null);
});

test('Texte: Sonne am Tag, klar in der Nacht, unbekannte Nummern stürzen nicht ab', () => {
  assert.equal(describe(0, true).text, 'Sonnig');
  assert.equal(describe(0, false).text, 'Klar');
  assert.equal(describe(63, false).text, 'Regen');
  assert.equal(describe(1234).text, 'Unbekannt');
});

test('Nebel: nur, wenn auch die vorhergesagte Sicht schlecht ist', () => {
  const foggy = (visibility) => { const raw = rawForecast({ hour: () => ({ code: 45, cloud: 0.6 }) }); raw.hourly.visibility = raw.hourly.time.map(() => visibility); raw.current.visibility = visibility; return readForecast(raw); };
  assert.deepEqual([foggy(600), foggy(20000), foggy(null)].map((d) => [d.current.code, d.hours[40].code]), [[45, 45], [2, 2], [45, 45]]);
  assert.equal(describe(45).text, 'Nebel möglich');
});

test('Niederschlag: Art aus der Nummer, Nummer aus Art und Stärke', () => {
  assert.deepEqual([3, 45, 51, 56, 63, 66, 73, 80, 86, 95].map(fallOf), [null, null, 'drizzle', 'ice', 'rain', 'ice', 'snow', 'showers', 'snowshowers', 'storm']);
  assert.deepEqual([0.2, 2.5, 10].map((rate) => fallCode('rain', rate)), [61, 63, 65]);
  assert.deepEqual([0.2, 1, 5].map((rate) => fallCode('snow', rate)), [71, 73, 75]);
  assert.deepEqual([fallCode('ice', 3), fallCode('storm', 0.1), fallCode('drizzle', 0.1), fallCode('showers', 12)], [66, 95, 51, 82]);
});

test('UV-Index in Worten', () => {
  assert.deepEqual([0, 2.4, 2.6, 5.4, 6, 8, 11.2].map(uvName), ['niedrig', 'niedrig', 'mäßig', 'mäßig', 'hoch', 'sehr hoch', 'extrem']);
});

test('Regenmenge der letzten Viertelstunde wird auf eine Stunde hochgerechnet', () => {
  assert.equal(read({ current: { precipitation: 0.5 } }).current.rain, 2);
  assert.equal(HOUR, 3600000);
});

test('Regen nur in der Nacht wird als solcher erkannt', () => {
  const nightly = (...wet) => daysFrom(read({ hour: (h) => (wet.includes(h) ? { rain: 1, prob: 80, code: 61 } : {}) }), at(12)).days[1].nightly;
  assert.deepEqual([nightly(26, 27), nightly(26, 34), nightly(46)], [true, false, true]); // 2 Uhr, dazu 10 Uhr, 22 Uhr
});
