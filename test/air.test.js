import test from 'node:test';
import assert from 'node:assert/strict';
import { readAir } from '../js/air.js';

test('Luftqualität: Zahl und Wort nach europäischem Index', () => {
  const name = (european_aqi) => readAir({ current: { european_aqi } }).name;
  assert.deepEqual([12, 20, 21, 55, 80, 99, 180].map(name), ['gut', 'gut', 'ordentlich', 'mäßig', 'schlecht', 'sehr schlecht', 'extrem schlecht']);
});

test('Pollen: höchster Wert des Tages, die stärksten zuerst, Nullen fehlen', () => {
  const hourly = { alder_pollen: [0, 0.4], birch_pollen: [2, null, 140], grass_pollen: [5, 30], ragweed_pollen: [null, null], mugwort_pollen: [3] };
  assert.deepEqual(readAir({ current: {}, hourly }).pollen, [{ name: 'Birke', level: 'hoch' }, { name: 'Gräser', level: 'mittel' }, { name: 'Beifuß', level: 'gering' }]);
});

test('Keine Daten: alles leer statt Fehler', () => {
  for (const raw of [null, {}, { current: null }, { current: {} }]) {
    const air = readAir(raw);
    assert.equal(air.index, null);
    assert.equal(air.name, null);
    assert.deepEqual(air.pollen, []);
  }
});
