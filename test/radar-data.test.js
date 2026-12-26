import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, boundsAround, despeckle, paint, rainAt, readRadar, toGrid, warpMap } from '../js/radar-data.js';
import { NUERNBERG } from './helpers.js';

const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} statt ${expected}`);

test('Projektion trifft die vier Eckpunkte aus der Beschreibung des DWD (Raster DE1200, WGS 84)', () => {
  const corners = [ // Breite, Länge, Spalte, Zeile (äußere Pixelkanten)
    [55.86208711, 1.46330151, -0.5, -0.5],
    [55.84543856, 18.73161645, 1099.5, -0.5],
    [45.68460578, 16.58086935, 1099.5, 1199.5],
    [45.69642538, 3.566994635, -0.5, 1199.5],
  ];
  for (const [lat, lon, col, row] of corners) {
    const grid = toGrid(lat, lon);
    near(grid.col, col, 0.001, `Spalte bei ${lat}/${lon}`);
    near(grid.row, row, 0.001, `Zeile bei ${lat}/${lon}`);
  }
});

const SIZE = 61;
/** Antwort von Bright Sky, unkomprimiert. value(x, y, Bildnummer) in 0,01 mm je 5 Minuten */
function answer(value, { frames = 3, place = NUERNBERG } = {}) {
  const { col, row } = toGrid(place.lat, place.lon);
  const [left, top] = [Math.round(col) - 30, Math.round(row) - 30];
  return {
    bbox: [top, left, top + SIZE - 1, left + SIZE - 1],
    radar: Array.from({ length: frames }, (_, n) => ({
      timestamp: new Date(Date.UTC(2026, 5, 14, 12, n * 5)).toISOString(),
      source: 'radolan::RV::2026-06-14T12:05Z',
      precipitation_5: Array.from({ length: SIZE }, (_, y) => Array.from({ length: SIZE }, (_, x) => value(x, y, n))),
    })),
  };
}

test('Bilder lesen: nach Zeit geordnet, Vorhersage erkannt', async () => {
  const raw = answer(() => 0);
  raw.radar.reverse();
  const radar = await readRadar(raw);
  assert.deepEqual(radar.frames.map((f) => f.forecast), [false, false, true]);
  assert.ok(radar.frames[0].time < radar.frames[2].time);
});

test('Gepackte Bilder (so kommen sie vom Dienst)', async () => {
  const raw = answer((x, y) => x + y, { frames: 1 });
  const values = Uint16Array.from(raw.radar[0].precipitation_5.flat());
  const packed = await new Response(new Blob([values]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
  raw.radar[0].precipitation_5 = Buffer.from(packed).toString('base64');
  const { frames } = await readRadar(raw);
  assert.equal(frames[0].values[30 * SIZE + 30], 60);
});

test('Unvollständige Antworten sind ein Fehler', async () => {
  await assert.rejects(readRadar(null));
  await assert.rejects(readRadar({ radar: [] }));
  const raw = answer(() => 0);
  raw.bbox[2] += 1;
  await assert.rejects(readRadar(raw), /Größe/);
});

test('Regen am Ort: 1 mm in 5 Minuten sind 12 mm pro Stunde', async () => {
  const steps = rainAt(await readRadar(answer((x, y, n) => (n === 1 ? 100 : 0))), NUERNBERG);
  assert.deepEqual(steps.map((s) => Math.round(s.rate * 100) / 100), [0, 12, 0]);
  assert.equal(steps[1].to - steps[1].from, 300000);
  assert.equal(steps[1].to, Date.UTC(2026, 5, 14, 12, 5), 'der Wert gilt für die fünf Minuten davor');
  assert.deepEqual(rainAt(await readRadar(answer(() => 100)), { lat: 53.55, lon: 9.99 }), [], 'Ort liegt nicht im Bild');
});

test('Windräder und Vögel: einzelne Punkte verschwinden, echter Regen bleibt', () => {
  const field = (points) => { const v = new Uint16Array(25); points.forEach(([x, y, value]) => { v[y * 5 + x] = value; }); return v; };
  assert.ok(despeckle(field([[2, 2, 900]]), 5, 5).every((v) => v === 0));
  const shower = field([[1, 2, 20], [2, 2, 30], [3, 2, 25], [2, 3, 20]]);
  assert.deepEqual(despeckle(shower, 5, 5), shower);
  const spike = despeckle(field([[1, 2, 20], [2, 2, 900], [3, 2, 25], [2, 3, 20]]), 5, 5);
  assert.equal(spike[12], 25, 'Ausreißer im Regen wird auf den stärksten Nachbarn gestutzt');
});

test('Auf der Karte liegt der Regen dort, wo er gemessen wurde', async () => {
  const erlangen = { lat: 49.5897, lon: 11.012 };
  const [here, shower] = [NUERNBERG, erlangen].map((p) => toGrid(p.lat, p.lon));
  const [left, top] = [Math.round(here.col) - 30, Math.round(here.row) - 30];
  const radar = await readRadar(answer((x, y) => (Math.hypot(x + left - shower.col, y + top - shower.row) < 3 ? 200 : 0), { frames: 1 }));
  const bounds = boundsAround(NUERNBERG, 25000);
  const size = 100;
  const pixels = new Uint8ClampedArray(size * size * 4);
  const colours = STEPS.map((_, i) => [i, 0, 0]);
  paint(radar, radar.frames[0], warpMap(radar, bounds, size), colours, pixels);
  const wet = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (pixels[(y * size + x) * 4 + 3]) wet.push([x + 0.5, y + 0.5, pixels[(y * size + x) * 4]]);
  const middle = (i) => wet.reduce((sum, p) => sum + p[i], 0) / wet.length;
  const [[south, west], [north, east]] = bounds;
  near(middle(0), ((erlangen.lon - west) / (east - west)) * size, 0.6, 'waagerecht'); // 1 Bildpunkt = 500 m
  near(middle(1), ((north - erlangen.lat) / (north - south)) * size, 0.6, 'senkrecht');
  assert.equal(Math.max(...wet.map((p) => p[2])), 3, '24 mm pro Stunde ist die vierte Stufe');
  assert.equal(pixels[3], 0, 'Ecken sind durchsichtig');
});
