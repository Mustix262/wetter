import test from 'node:test';
import assert from 'node:assert/strict';
import { moonName, moonPhase, moonPosition, sunPosition } from '../js/astro.js';

const [LAT, LON] = [49.45, 11.08];
const near = (actual, expected, tolerance, what) => assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} statt ${expected}`);

test('Mittagssonne: im Sommer 64°, im Winter 17° hoch und genau im Süden', () => {
  // Wahrer Mittag in Nürnberg: 12 Uhr UTC minus 44 Minuten (Länge) plus Zeitgleichung
  const summer = sunPosition(Date.UTC(2026, 5, 21, 11, 17), LAT, LON);
  near(summer.altitude, 90 - LAT + 23.44, 0.3, 'Höhe im Sommer');
  near(summer.azimuth, 180, 1, 'Richtung im Sommer');
  const winter = sunPosition(Date.UTC(2026, 11, 21, 11, 14), LAT, LON);
  near(winter.altitude, 90 - LAT - 23.44, 0.3, 'Höhe im Winter');
  near(winter.azimuth, 180, 1, 'Richtung im Winter');
});

test('Sonne: morgens im Osten, abends im Westen, nachts unter dem Horizont', () => {
  const day = (h) => sunPosition(Date.UTC(2026, 2, 20, h), LAT, LON);
  near(day(6).azimuth, 100, 8, 'morgens');
  near(day(17).azimuth, 265, 8, 'abends');
  assert.ok(day(23).altitude < -30);
});

test('Auf der Südhalbkugel steht die Mittagssonne im Norden', () => {
  const { azimuth } = sunPosition(Date.UTC(2026, 11, 26, 10, 47), -33.93, 18.42);
  assert.ok(azimuth < 20 || azimuth > 340, `Richtung ${azimuth}`);
});

test('Mond: Neumond am 9. und Vollmond am 24. Dezember 2026', () => {
  const dark = moonPhase(Date.UTC(2026, 11, 9, 1));
  assert.ok(dark.fraction < 0.01);
  assert.ok(dark.phase < 0.02 || dark.phase > 0.98);
  const full = moonPhase(Date.UTC(2026, 11, 24, 1, 30));
  assert.ok(full.fraction > 0.99);
  near(full.phase, 0.5, 0.02, 'Vollmond');
  assert.equal(moonName(full.phase), 'Vollmond');
  assert.equal(moonName(dark.phase), 'Neumond');
});

test('Mond: dazwischen erst zunehmend, dann abnehmend', () => {
  assert.equal(moonName(moonPhase(Date.UTC(2026, 11, 17, 6)).phase), 'zunehmender Halbmond');
  assert.equal(moonName(moonPhase(Date.UTC(2026, 11, 31, 0)).phase), 'abnehmender Halbmond');
});

test('Der Vollmond steht der Sonne gegenüber', () => {
  const time = Date.UTC(2026, 11, 24, 1, 30);
  const [sun, moon] = [sunPosition(time, LAT, LON), moonPosition(time, LAT, LON)];
  assert.ok(sun.altitude < 0 && moon.altitude > 40);
});
