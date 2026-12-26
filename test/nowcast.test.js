import test from 'node:test';
import assert from 'node:assert/strict';
import { fallKind, hedgeFor, nowcast, rainBlocks, rainName, trustRadar } from '../js/nowcast.js';
import { readForecast } from '../js/weather.js';
import { BERLIN, at, rawForecast, steps } from './helpers.js';

const NOW = at(14); // 14:00 Uhr
const say = (rate, options = {}, next = null, kind = 'rain') => nowcast(steps(NOW, rate, options), NOW, BERLIN, kind, next);
const between = (from, to, rate = 1) => (minute) => (minute >= from && minute < to ? rate : 0);

test('Trocken', () => {
  const dry = say(() => 0);
  assert.equal(dry.text, 'Kein Regen in den nächsten 2 Stunden');
  assert.equal(dry.wet, false);
  assert.equal(say(() => 0, {}, null, 'snow').text, 'Kein Schnee in den nächsten 2 Stunden');
});

test('Es regnet gerade und hört auf', () => {
  assert.equal(say(between(-10, 40, 4)).text, 'Regen bis etwa 14:40 Uhr');
});

test('Regen kommt später und geht wieder', () => {
  assert.equal(say(between(30, 75, 1)).text, 'Leichter Regen von 14:30 bis etwa 15:15 Uhr');
});

test('Regen ohne absehbares Ende', () => {
  assert.equal(say(() => 1).text, 'Leichter Regen, auch in den nächsten 2 Stunden');
  assert.equal(say(between(60, 999, 12)).text, 'Starker Regen ab etwa 15:00 Uhr');
});

test('Die Stundenvorhersage verlängert den Blick, damit sich zwei Sätze nicht widersprechen', () => {
  const next = { from: at(16), to: at(18) };
  assert.equal(say(() => 1, {}, next).text, 'Leichter Regen bis etwa 18 Uhr');
  assert.equal(say(between(60, 999, 3), {}, next).text, 'Regen von 15:00 bis etwa 18 Uhr');
  assert.equal(say(() => 1, {}, { from: at(16), to: at(26) }).text, 'Leichter Regen bis morgen etwa 2 Uhr');
  assert.equal(say(() => 1, {}, { from: at(20), to: at(22) }).text, 'Leichter Regen, auch in den nächsten 2 Stunden', 'gehört nicht mehr dazu');
});

test('Zwei Schauer', () => {
  const two = say((m) => between(0, 20)(m) + between(80, 100)(m));
  assert.equal(two.text, 'Leichter Regen bis etwa 14:20 Uhr');
  assert.equal(two.more, 'Ab etwa 15:20 Uhr regnet es wieder.');
  assert.equal(say((m) => between(0, 20)(m) + between(80, 100)(m), {}, null, 'snow').more, 'Ab etwa 15:20 Uhr schneit es wieder.');
});

test('Zu wenig Daten: lieber kein Satz als ein falscher', () => {
  assert.equal(say(() => 0, { to: 45 }), null);
  assert.equal(nowcast([], NOW, BERLIN), null);
  assert.equal(say(() => 0, { to: 90 }).text, 'Kein Regen bis 15:30 Uhr');
});

test('Kurze Pausen trennen nicht, einzelne Tröpfchen zählen nicht', () => {
  assert.equal(rainBlocks(steps(NOW, (m) => (m === 20 ? 0 : between(0, 60)(m)))).length, 1);
  assert.equal(rainBlocks(steps(NOW, between(20, 25, 0.5))).length, 0);
  assert.equal(rainBlocks(steps(NOW, between(20, 25, 9))).length, 1, 'ein kurzer kräftiger Guss zählt');
  assert.equal(rainBlocks(steps(NOW, () => 0.1)).length, 0);
});

test('Stärke in Worten', () => {
  assert.deepEqual([0.5, 2.5, 10, 50].map((r) => rainName(r)), ['Leichter Regen', 'Regen', 'Starker Regen', 'Sehr starker Regen']);
  assert.equal(rainName(3, 'snow'), 'Schneefall');
  assert.equal(rainName(0.3, 'ice'), 'Gefrierender Regen');
});

test('Regen, Schnee oder Glatteis?', () => {
  const kind = (h) => fallKind(readForecast(rawForecast({ now: NOW, hour: () => h })), NOW);
  assert.equal(kind({}), 'rain');
  assert.equal(kind({ code: 73, temp: -1 }), 'snow');
  assert.equal(kind({ code: 66, temp: -1 }), 'ice');
  assert.equal(kind({ code: 3, temp: -4 }), 'snow', 'kalt und trocken: fiele etwas, dann als Schnee');
  assert.equal(kind({ code: 61, temp: 0.3 }), 'rain');
});

test('Radar schlägt Modell, wenn es um den Regen im Moment geht', () => {
  const model = (code, rain = 0) => ({ code, rain, cloud: 1, temp: 12 });
  assert.equal(trustRadar(model(61, 0.4), steps(NOW, () => 0), NOW, 'rain').code, 3, 'gemeldet, aber nichts da');
  assert.equal(trustRadar(model(3, 0), steps(NOW, () => 4), NOW, 'rain').code, 63, 'nicht gemeldet, aber es regnet');
  assert.equal(trustRadar(model(3, 0), steps(NOW, () => 0.6), NOW, 'snow').code, 71);
  assert.equal(trustRadar(model(63, 3), steps(NOW, () => 1.2), NOW, 'rain').rain, 1.2);
  assert.equal(trustRadar(model(95, 2), steps(NOW, () => 0), NOW, 'rain').code, 3, 'auch ein Gewitter, das nicht da ist');
  assert.deepEqual([0.5, 4, 20].map((rate) => trustRadar(model(63, 3), steps(NOW, () => rate), NOW, 'rain').code), [61, 63, 65], 'wie stark es regnet, weiß das Radar besser');
  assert.equal(trustRadar(model(51, 0.1), steps(NOW, () => 1.5), NOW, 'rain').code, 61);
  assert.equal(trustRadar(model(95, 2), steps(NOW, () => 6), NOW, 'rain').code, 95);
  assert.equal(trustRadar(model(3), steps(NOW, () => 0.2), NOW, 'rain').code, 3, 'ein Hauch auf dem Radar kommt selten unten an');
  assert.deepEqual(trustRadar(model(61, 1), [], NOW, 'rain'), model(61, 1), 'ohne Radar bleibt alles');
});

test('Kalt und die meisten Modelle melden Regen: Niesel fällt auch bei leerem Radar', () => {
  const model = { code: 63, rain: 3, cloud: 1, temp: 6 };
  const now = (prob, temp, kind = 'rain') => trustRadar(model, steps(NOW, () => 0), NOW, kind, { prob, temp }).code;
  assert.deepEqual([now(80, 6), now(80, 15), now(40, 6), now(80, -2, 'snow')], [51, 3, 3, 71]);

  const data = (hour) => readForecast(rawForecast({ now: NOW, hour: () => hour }));
  const hedge = (hour, hasRadar = true, kind = 'rain') => hedgeFor(data(hour), NOW, kind, hasRadar);
  assert.equal(hedge({ prob: 70, temp: 5 }), 'Höchstens etwas Niesel');
  assert.equal(hedge({ prob: 70, temp: 5 }, true, 'ice'), 'Vielleicht Glatteis');
  assert.equal(hedge({ prob: 70, temp: 18 }), null, 'im Sommer stimmt das Radar');
  assert.equal(hedge({ prob: 30, temp: 5 }), null);
  assert.equal(hedge({ prob: 70, temp: 18 }, false), 'Vielleicht Regen', 'ohne Radar zählen nur die Modelle');
  const careful = nowcast(steps(NOW, () => 0), NOW, BERLIN, 'rain', null, 'Höchstens etwas Niesel');
  assert.deepEqual([careful.text, careful.wet, careful.hedged], ['Höchstens etwas Niesel in den nächsten 2 Stunden', false, true]);
});
