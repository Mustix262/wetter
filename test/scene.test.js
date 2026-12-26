import test from 'node:test';
import assert from 'node:assert/strict';
import { drawFall } from '../js/fall.js';
import { drawScene, sceneMood, sockAngles } from '../js/scene.js';

const PLACE = { lat: 49.45, lon: 11.08 };
const NOON = Date.UTC(2026, 5, 21, 11);
const NIGHT = Date.UTC(2026, 11, 24, 22);
const BASE = { ...PLACE, time: NOON, code: 1, cloud: 0.2, rain: 0, wind: 12, windFrom: 270, temp: 18, snowDepth: 0 };
const BOX = { width: 390, height: 462, top: 47 };
const draw = (change = {}, box = BOX) => drawScene({ ...BASE, ...change }, box);

test('Jede Wetterlage ergibt eine gültige Zeichnung, zu jeder Tageszeit und auf jeder Bildschirmbreite', () => {
  const codes = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99, 1234];
  for (const code of codes) {
    for (let hour = 0; hour < 24; hour += 3) {
      for (const width of [320, 390, 768, 1440]) {
        const { svg } = draw({ code, cloud: code > 2 ? 1 : code * 0.3, time: Date.UTC(2026, 0, 12, hour), snowDepth: 0.05, temp: -3, wind: hour * 4 }, { width, height: 470, top: 0 });
        assert.doesNotMatch(svg, /NaN|undefined|null|Infinity/, `Code ${code}, ${hour} Uhr, Breite ${width}`);
        assert.equal((svg.match(/<g[ >]/g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length, 'Gruppen geschlossen');
      }
    }
  }
});

test('Fehlende Werte (Wind, Schneehöhe) bringen die Zeichnung nicht durcheinander', () => {
  const { svg } = drawScene({ ...PLACE, time: NOON, code: 3 }, BOX);
  assert.doesNotMatch(svg, /NaN|undefined/);
});

test('Schnee liegt nur, wenn mindestens 1 cm liegt – nicht schon, weil es schneit', () => {
  assert.equal(sceneMood({ ...BASE, code: 73, snowDepth: 0 }).snowy, false);
  assert.equal(sceneMood({ ...BASE, code: 0, snowDepth: 0.03 }).snowy, true);
});

test('Schornsteine rauchen nur bei Kälte', () => {
  assert.match(draw({ temp: 2 }).svg, /class="smoke"/);
  assert.doesNotMatch(draw({ temp: 18 }).svg, /class="smoke"/);
});

test('Blitz nur bei Gewitter, Sterne nur nachts bei klarem Himmel', () => {
  assert.match(draw({ code: 95, cloud: 1 }).svg, /class="bolt"/);
  assert.doesNotMatch(draw({ code: 82, cloud: 1 }).svg, /class="bolt"/);
  const stars = (svg) => (svg.match(/<circle/g) ?? []).length;
  assert.ok(stars(draw({ time: NIGHT, cloud: 0, code: 0 }).svg) > stars(draw({ time: NIGHT, cloud: 1, code: 3 }).svg) + 20);
});

test('Fenster leuchten am Abend, mitten in der Nacht nur noch einzelne', () => {
  const lit = (hour, utc) => (draw({ time: Date.UTC(2026, 11, 24, utc), code: 0, cloud: 0, hour }).svg.match(/#ffd36b/g) ?? []).length;
  assert.ok(lit(19, 18) > lit(2, 1));
  assert.ok(lit(2, 1) >= 1);
  assert.equal(lit(12, 11), 0);
});

test('Windsack: hängt bei Windstille, steht ab etwa 28 km/h waagerecht, Ring für Ring', () => {
  assert.ok(sockAngles(0).every((a) => a > 78));
  assert.ok(sockAngles(30).every((a) => a < 10));
  const half = sockAngles(14);
  assert.ok(half[0] < 10 && half[4] > 78, 'vorne straff, hinten schlaff');
  for (let wind = 0; wind < 40; wind++) sockAngles(wind).forEach((a, i) => assert.ok(sockAngles(wind + 1)[i] <= a + 1e-9));
});

test('Windsack: Blick nach Süden, also weht Westwind nach links und Ostwind nach rechts', () => {
  assert.match(draw({ windFrom: 270 }).svg, /class="cloth left"/);
  assert.match(draw({ windFrom: 90 }).svg, /class="cloth right"/);
  assert.match(draw({ windFrom: 270, lat: -34 }).svg, /class="cloth right"/, 'auf der Südhalbkugel geht der Blick nach Norden');
});

test('Regen treibt in dieselbe Richtung wie der Windsack', () => {
  const fall = (windFrom) => drawFall(sceneMood({ ...BASE, code: 63, rain: 3, wind: 40, windFrom }));
  assert.ok(fall(270).slant > 0, 'nach links');
  assert.ok(fall(90).slant < 0, 'nach rechts');
});

test('Regen und Schnee: Stärke bestimmt die Dichte, trockenes Wetter hat keine Ebene', () => {
  const fall = (code, rain = 0) => drawFall(sceneMood({ ...BASE, code, rain }));
  assert.equal(fall(3), null);
  const count = (f) => (f.layers[1].svg.match(/M/g) ?? []).length;
  assert.ok(count(fall(51)) < count(fall(61)) && count(fall(61)) < count(fall(63)) && count(fall(63)) < count(fall(65)));
  assert.equal(fall(73).kind, 'snow');
  assert.ok(fall(73).layers[0].seconds > fall(63).layers[0].seconds * 5, 'Schnee fällt langsamer');
});

test('Die Kachel wiederholt sich ohne sichtbare Kante', () => {
  const { layers, tile } = drawFall(sceneMood({ ...BASE, code: 65, rain: 12 }));
  for (const { svg } of layers) {
    const ends = [...svg.matchAll(/M[\d.]+ (-?[\d.]+)V([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const over = ends.filter(([, end]) => end > tile.height);
    const again = ends.filter(([start]) => start < 0);
    assert.equal(over.length, again.length, 'was unten übersteht, beginnt oben noch einmal');
  }
});
