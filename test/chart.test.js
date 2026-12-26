import test from 'node:test';
import assert from 'node:assert/strict';
import { dayText, drawHours, hourText, smoothPath } from '../js/chart.js';
import { symbol, weatherIcon } from '../js/icons.js';
import { hoursFrom, readForecast } from '../js/weather.js';
import { BERLIN, at, rawForecast } from './helpers.js';

const NOW = at(12);
const hoursOf = (hour) => hoursFrom(readForecast(rawForecast({ hour })), NOW, 25);
const wave = (h) => ({ temp: 12 + 8 * Math.sin(h / 4) });
const draw = (hour, options = {}) => drawHours(hoursOf(hour), { width: 390, zone: BERLIN, now: NOW + 600000, ...options });

test('Die Linie geht durch alle Werte und schießt nirgends darüber hinaus', () => {
  const points = [[0, 50], [10, 50], [20, 10], [30, 10], [40, 80]];
  const numbers = smoothPath(points).match(/-?[\d.]+/g).map(Number);
  const [first, ...rest] = Array.from({ length: numbers.length / 2 }, (_, i) => [numbers[i * 2], numbers[i * 2 + 1]]);
  assert.deepEqual(first, points[0]);
  assert.deepEqual(rest.filter((_, i) => i % 3 === 2), points.slice(1));
  assert.ok(rest.every(([, y]) => y >= 10 && y <= 80));
  assert.equal(smoothPath([[0, 5], [10, 5]]), 'M0 5C3.3 5 6.7 5 10 5');
});

test('Gültige Zeichnung auf jeder Breite, bei Hitze, Frost und Dauerregen', () => {
  for (const width of [280, 320, 390, 700, 1100]) {
    for (const hour of [wave, () => ({ temp: -12 }), () => ({ temp: 38 }), (h) => ({ rain: h % 5, prob: 90, code: 63 }), () => ({ prob: null })]) {
      const { svg } = draw(hour, { width });
      assert.doesNotMatch(svg, /NaN|undefined|null|Infinity/);
    }
  }
});

test('Regenfeld erscheint nur, wenn Regen kommt', () => {
  const dry = draw(wave);
  const wet = draw((h) => (h >= 18 && h < 21 ? { rain: h === 19 ? 2.4 : 0.6, prob: 80, code: 63 } : {}));
  assert.doesNotMatch(dry.svg, /class="rain"/);
  assert.equal(wet.svg.match(/class="rain"/g).length, 3);
  assert.match(wet.svg, />2,4 mm</, 'die höchste Säule ist beschriftet');
  assert.match(wet.svg, />80<tspan[^>]*>%</);
  assert.ok(wet.height > dry.height);
});

test('Nulllinie nur, wenn die Temperatur sie kreuzt', () => {
  assert.match(draw((h) => ({ temp: h < 20 ? 4 : -4 })).svg, /class="frost"/);
  assert.doesNotMatch(draw(wave).svg, /class="frost"/);
});

test('Fast gleiche Temperatur ergibt fast eine Gerade und keinen Zickzack', () => {
  const { y } = draw((h) => ({ temp: h % 2 ? 10 : 10.4 }));
  assert.ok(Math.abs(y(10) - y(10.4)) < 5);
});

test('Beschriftung: „Jetzt“ verdrängt die Uhrzeit daneben', () => {
  const labels = [...draw(wave).svg.matchAll(/class="hour[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(labels, ['15', '18', '21', '0', '3', '6', '9', '12', 'Jetzt']);
});

test('Eine Stunde in Worten', () => {
  const [hour] = hoursOf(() => ({ temp: 7.6, rain: 1.25, code: 63, wind: 14, prob: 90 }));
  assert.equal(hourText(hour, BERLIN), '12 Uhr: 8°, Regen, 1,3 mm, Wind 14 km/h');
});

test('Zu jeder Wetter-Nummer gibt es ein Symbol, tagsüber mit Sonne, nachts mit Mond', () => {
  for (const code of [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99, 1234]) {
    assert.match(weatherIcon(code, true), /^<svg.*<(path|circle).*<\/svg>$/);
    assert.doesNotMatch(symbol(code, true), /NaN|undefined/);
  }
  assert.match(symbol(0, true), /w-sun/);
  assert.match(symbol(0, false), /w-moon/);
});

test('Ein Tag in Worten, mit Spanne nur bei großer Unsicherheit', () => {
  const day = { code: 61, max: 6.4, min: 1, rain: 2.34, prob: 80, gust: 41.6, doubt: 1, sunrise: at(5), sunset: at(21.5) };
  assert.equal(dayText(day, BERLIN), 'Leichter Regen, Sonne 05:00 bis 21:30 Uhr, Böen bis 42 km/h, 2,3 mm Niederschlag');
  assert.equal(dayText({ ...day, rain: 0, code: 3, doubt: 2.6 }, BERLIN), 'Bedeckt, Sonne 05:00 bis 21:30 Uhr, Böen bis 42 km/h. Höchstwert noch unsicher: 4° bis 9°');
  assert.doesNotMatch(dayText({ ...day, doubt: undefined }, BERLIN), /unsicher|NaN/);
  assert.match(dayText({ ...day, code: 3, prob: 35 }, BERLIN), /km\/h, vielleicht 2,3 mm Niederschlag$/);
  assert.match(dayText({ ...day, code: 3, prob: 5, nightly: true }, BERLIN), /km\/h, 2,3 mm Niederschlag in der Nacht$/);
});
