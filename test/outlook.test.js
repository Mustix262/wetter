import test from 'node:test';
import assert from 'node:assert/strict';
import { nextRain, outlook } from '../js/outlook.js';
import { currentWeather, readForecast } from '../js/weather.js';
import { at, rawForecast, steps } from './helpers.js';

const RAIN = { rain: 1.2, prob: 80, code: 63 };
function look({ now = at(12), hour = () => ({}), current = {}, radar = null } = {}) {
  const data = readForecast(rawForecast({ now, hour, current }));
  return outlook(data, now, { current: currentWeather(data, now), radar });
}
const inHours = (from, to, values = RAIN) => (h) => (h >= from && h < to ? values : {});

test('Ruhiges Wetter: zwei kurze Sätze, nicht mehr', () => {
  assert.deepEqual(look(), { ...look(), title: 'Kein Regen in den nächsten 2 Stunden', text: 'Es bleibt 24 Stunden trocken.', wet: false });
});

test('Regen am Abend, in der Nacht, morgen', () => {
  assert.equal(look({ hour: inHours(18, 21) }).text, 'Ab etwa 18 Uhr Regen.');
  assert.equal(look({ hour: inHours(26, 29) }).text, 'In der Nacht ab etwa 2 Uhr Regen.');
  assert.equal(look({ hour: inHours(33, 35) }).text, 'Morgen ab etwa 9 Uhr Regen.');
  assert.equal(look({ hour: inHours(18, 20, { rain: 0.3, prob: 45, code: 80 }) }).text, 'Ab etwa 18 Uhr vielleicht etwas Regen.');
});

test('Schnee und Glatteis werden beim Namen genannt', () => {
  assert.match(look({ hour: inHours(18, 22, { rain: 1, prob: 90, code: 73, temp: -1 }) }).text, /^Ab etwa 18 Uhr Schnee\./);
  assert.match(look({ hour: inHours(18, 22, { rain: 1, prob: 90, code: 66, temp: -1 }) }).text, /^Ab etwa 18 Uhr gefrierender Regen\./);
});

test('Es regnet: Überschrift aus dem Radar, danach kein Widerspruch', () => {
  const now = at(12);
  const wet = look({ now, hour: inHours(12, 15), radar: steps(now, () => 3) });
  assert.equal(wet.title, 'Regen bis etwa 15 Uhr');
  assert.equal(wet.text, 'Danach bleibt es trocken.');
  assert.equal(wet.wet, true);
  const again = look({ now, hour: (h) => ((h >= 12 && h < 14) || (h >= 20 && h < 22) ? RAIN : {}), radar: steps(now, (m) => (m < 60 ? 3 : 0)) });
  assert.equal(again.title, 'Regen bis etwa 13:00 Uhr');
  assert.equal(again.text, 'Ab etwa 20 Uhr wieder Regen.');
});

test('Leeres Radar, aber kalt und trüb: kein Versprechen, dass es trocken bleibt', () => {
  const now = at(12);
  const cold = look({ now, hour: inHours(12, 14, { rain: 0.2, prob: 75, code: 61, temp: 4 }), radar: steps(now, () => 0) });
  assert.equal(cold.title, 'Höchstens etwas Niesel in den nächsten 2 Stunden');
  assert.equal(cold.text, 'Danach bleibt es trocken.');
});

test('Reicht das Radar nicht weit genug, zählt die Vorhersage in Viertelstunden', () => {
  const now = at(12);
  assert.equal(look({ now, radar: steps(now, () => 5, { to: 20 }) }).title, 'Kein Regen in den nächsten 2 Stunden');
});

test('Sturm geht vor Frost, Frost vor Temperatursprung', () => {
  const hour = (h) => ({ gust: h === 19 ? 82 : 20, temp: h > 24 && h < 30 ? -4 : 8 });
  assert.match(look({ hour }).text, /Am Abend Sturmböen bis 82 km\/h\.$/);
  assert.match(look({ hour: (h) => ({ temp: h >= 26 && h < 30 ? -4 : 8 }) }).text, /In der Nacht Frost bis −4°\.$/);
});

test('Hitze und Temperatursprünge', () => {
  const warm = (today, tomorrow, yesterday = today) => ({ now: at(9), hour: (h) => ({ temp: h < 0 ? yesterday : h < 24 ? (h === 15 ? today : today - 6) : tomorrow }) });
  assert.match(look(warm(33, 33)).text, /Heute wird es heiß, bis 33°\.$/);
  assert.match(look(warm(20, 26)).text, /Morgen wird es 6 Grad wärmer\.$/);
  assert.match(look(warm(20, 14)).text, /Morgen wird es 6 Grad kälter\.$/);
  assert.match(look(warm(20, 20, 13)).text, /Heute 7 Grad wärmer als gestern\.$/);
  assert.doesNotMatch(look(warm(20, 22, 18)).text, /Grad/);
});

test('Eine einzelne trockene Stunde gilt nicht als Ende des Regens', () => {
  const data = readForecast(rawForecast({ hour: (h) => ([14, 15, 17].includes(h) ? RAIN : {}) }));
  const rain = nextRain(data, at(12), at(36));
  assert.equal(rain.from, at(14));
  assert.equal(rain.to, at(18));
  assert.ok(Math.abs(rain.sum - 3.6) < 1e-9);
  assert.equal(nextRain(data, at(18), at(36)), null);
});

test('Zu alte Daten: keine Aussage über Stunden, die niemand kennt', () => {
  const data = readForecast(rawForecast());
  const late = at(7 * 24 - 8); // nur noch acht Stunden im Speicher
  const { text } = outlook(data, late, { current: currentWeather(data, late) });
  assert.doesNotMatch(text, /trocken/);
});
