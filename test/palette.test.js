import test from 'node:test';
import assert from 'node:assert/strict';
import { colours, mix, season } from '../js/palette.js';
import { contrast } from './helpers.js';

const NBG = { time: Date.UTC(2026, 5, 21), lat: 49.45 };

test('Weiße Schrift ist auf jedem Himmel lesbar: jede Sonnenhöhe, Bewölkung und Wetterlage', () => {
  let checked = 0;
  for (let altitude = -20; altitude <= 60; altitude += 1) {
    for (const morning of [true, false]) {
      for (const dull of [0, 0.25, 0.5, 0.75, 1]) {
        for (const deck of ['day', 'rain', 'storm', 'snow', 'fog']) {
          for (const month of [0, 3, 6, 9]) {
            const c = colours({ altitude, morning, dull, deck, snowy: month === 0, time: Date.UTC(2026, month, 15), lat: 49.45 });
            const where = `Höhe ${altitude}, ${morning ? 'morgens' : 'abends'}, Decke ${dull} ${deck}, Monat ${month}`;
            // Kleine Schrift steht auf dem Himmel und den beiden äußeren Ringen, die große Temperatur auch auf dem innersten
            for (const i of [0, 1, 2]) assert.ok(contrast('#ffffff', c.sky[i]) >= 4.5, `Himmel ${i} ${c.sky[i]} bei ${where}`);
            assert.ok(contrast('#ffffff', c.sky[3]) >= 3, `Himmel 3 ${c.sky[3]} bei ${where}`);
            // Bei geschlossener Decke liegen die drei Wolkenlagen hinter der Schrift
            if (dull === 1) for (const layer of c.layers.slice(0, 3)) assert.ok(contrast('#ffffff', layer) >= 4.5, `Wolke ${layer} bei ${where}`);
            assert.ok(contrast('#ffffff', c.land[2]) >= 7, `Boden ${c.land[2]} bei ${where}`);
            checked++;
          }
        }
      }
    }
  }
  assert.ok(checked > 10000);
});

test('Farben mischen: Enden bleiben genau, die Mitte liegt dazwischen', () => {
  assert.equal(mix('#115a97', '#ffffff', 0), '#115a97');
  assert.equal(mix('#115a97', '#ffffff', 1), '#ffffff');
  assert.match(mix('#000000', '#ffffff', 0.5), /^#[0-9a-f]{6}$/);
  assert.ok(contrast(mix('#000000', '#ffffff', 0.5), '#000000') > 3);
});

test('Kontrast nach WCAG: Schwarz auf Weiß ist 21', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

test('Jahreszeiten: im Süden umgekehrt, in den Tropen immer Sommer', () => {
  const july = Date.UTC(2026, 6, 10);
  assert.equal(season(july, 50), 'summer');
  assert.equal(season(july, -34), 'winter');
  assert.equal(season(july, 5), 'summer');
  assert.equal(season(Date.UTC(2026, 11, 26), 50), 'winter');
});

test('Alle Farben sind gültig', () => {
  for (const altitude of [-30, 0, 30]) {
    const { day, glow, ...rest } = colours({ altitude, morning: true, dull: 0.3, snowy: true, ...NBG });
    for (const colour of Object.values(rest).flat()) assert.match(colour, /^#[0-9a-f]{6}$/);
    assert.ok(day >= 0 && day <= 1 && glow >= 0 && glow <= 1);
  }
});
