import test from 'node:test';
import assert from 'node:assert/strict';
import * as f from '../js/format.js';
import { BERLIN, HOUR, at } from './helpers.js';

const NOW = at(12);

test('Zahlen: Komma, echtes Minus, nie „−0“, Strich bei fehlenden Werten', () => {
  assert.equal(f.num(3.14159, 1), '3,1');
  assert.equal(f.degrees(-4.4), '−4°');
  assert.equal(f.degrees(-0.4), '0°');
  assert.equal(f.degrees(null), '–°');
  assert.equal(f.num(undefined), '–');
  assert.equal(f.num(NaN), '–');
  assert.equal(f.num(1013.4), '1013', 'Luftdruck ohne Tausenderpunkt');
  assert.equal(f.millimetres(0.44), '0,4 mm');
  assert.equal(f.millimetres(12.6), '13 mm');
});

test('Uhrzeiten in der Zeitzone des Ortes', () => {
  assert.equal(f.clock(at(9.5), BERLIN), '09:30');
  assert.equal(f.clock(at(9.5), 'America/New_York'), '03:30');
  assert.equal(f.oclock(at(18), BERLIN), '18 Uhr');
  assert.equal(f.oclock(at(18.5), BERLIN), '18:30 Uhr');
  assert.equal(f.oclock(at(24), BERLIN), '0 Uhr');
  assert.equal(f.clockHours(at(17.5), BERLIN), 17.5);
  assert.equal(f.hourOf(at(0), BERLIN), 0);
});

test('Heute, morgen, gestern und Wochentage', () => {
  assert.equal(f.dayName(at(1), BERLIN, NOW), 'heute');
  assert.equal(f.dayName(at(24), BERLIN, NOW), 'morgen');
  assert.equal(f.dayName(at(-1), BERLIN, NOW), 'gestern');
  assert.equal(f.dayName(at(50), BERLIN, NOW), 'Dienstag');
  assert.equal(f.dayAndTime(at(30), BERLIN, NOW), 'morgen 6 Uhr');
});

test('„morgen“ stimmt auch in den Nächten der Zeitumstellung', () => {
  const before = Date.UTC(2026, 2, 28, 22, 30); // Samstag 23:30, der Sonntag hat nur 23 Stunden
  assert.equal(f.dayName(Date.UTC(2026, 2, 29, 10), BERLIN, before), 'morgen');
  assert.equal(f.dayName(Date.UTC(2026, 2, 30, 10), BERLIN, before), 'Montag');
  const autumn = Date.UTC(2026, 9, 24, 22, 10); // Sonntag 0:10, der Tag hat 25 Stunden
  assert.equal(f.dayName(Date.UTC(2026, 9, 25, 22, 30), BERLIN, autumn), 'heute');
  assert.equal(f.dayName(Date.UTC(2026, 9, 25, 23, 30), BERLIN, autumn), 'morgen');
});

test('Tageszeiten in Worten', () => {
  assert.equal(f.partOfDay(at(19), BERLIN, NOW), 'am Abend');
  assert.equal(f.partOfDay(at(26), BERLIN, NOW), 'in der Nacht');
  assert.equal(f.partOfDay(at(31), BERLIN, NOW), 'morgen früh');
  assert.equal(f.partOfDay(at(39), BERLIN, NOW), 'morgen Nachmittag');
  assert.equal(f.partOfDay(at(60), BERLIN, NOW), 'am Dienstag');
});

test('Dauer', () => assert.equal(f.duration(8 * HOUR + 11 * 60000), '8 Std. 11 Min.'));

test('Windrichtung und Windstärke', () => {
  assert.equal(f.direction(0), 'Nord');
  assert.equal(f.direction(359), 'Nord');
  assert.equal(f.direction(225), 'Südwest');
  assert.equal(f.direction(-90), 'West');
  assert.equal(f.windName(0), 'Windstille');
  assert.equal(f.windName(24), 'mäßige Brise');
  assert.equal(f.windName(80), 'Sturm');
  assert.equal(f.windName(150), 'Orkan');
});
