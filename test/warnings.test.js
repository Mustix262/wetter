import test from 'node:test';
import assert from 'node:assert/strict';
import { eventName, placeName, readAlerts } from '../js/warnings.js';

const NOW = Date.parse('2026-06-14T12:00:00Z');
const alert = (change = {}) => ({ status: 'actual', severity: 'minor', event_de: 'WINDBÖEN', onset: '2026-06-14T10:00:00Z', expires: '2026-06-14T18:00:00Z', description_de: ' Text ', instruction_de: null, ...change });
const read = (...alerts) => readAlerts({ alerts }, NOW);

test('Aus Großbuchstaben werden normale Wörter', () => {
  const cases = {
    WINDBÖEN: 'Windböen',
    STURMBÖEN: 'Sturmböen',
    'SCHWERE STURMBÖEN': 'Schwere Sturmböen',
    'SCHWERES GEWITTER mit ORKANBÖEN und HEFTIGEM STARKREGEN': 'Schweres Gewitter mit Orkanböen und heftigem Starkregen',
    'SCHWERES GEWITTER mit EXTREMEN ORKANBÖEN, HEFTIGEM STARKREGEN und HAGEL': 'Schweres Gewitter mit extremen Orkanböen, heftigem Starkregen und Hagel',
    'EXTREM ERGIEBIGER DAUERREGEN': 'Extrem ergiebiger Dauerregen',
    'VORABINFORMATION SCHWERES GEWITTER': 'Vorabinformation schweres Gewitter',
    'STARKE HITZE': 'Starke Hitze',
    'HOHE UV-STRAHLUNG': 'Hohe UV-Strahlung',
    STARKWIND: 'Starkwind',
    FROST: 'Frost',
    GLÄTTE: 'Glätte',
    'UV-INDEX': 'Hohe UV-Strahlung',
  };
  for (const [input, output] of Object.entries(cases)) assert.equal(eventName(input), output);
  assert.equal(eventName(null), '');
});

test('Die stärkste Warnung steht oben, abgelaufene und Probewarnungen fehlen', () => {
  const list = read(
    alert(), alert({ event_de: 'FROST', severity: 'severe' }), alert({ event_de: 'NEBEL', severity: 'moderate' }),
    alert({ event_de: 'ALT', expires: '2026-06-14T11:59:00Z' }), alert({ event_de: 'PROBE', status: 'test' }),
  );
  assert.deepEqual(list.map((w) => [w.title, w.level]), [['Frost', 3], ['Nebel', 2], ['Windböen', 1]]);
  assert.equal(list[2].text, 'Text');
  assert.equal(list[2].advice, '');
});

test('Doppelte Warnungen erscheinen einmal, eine ohne Ende bleibt stehen', () => {
  assert.equal(read(alert(), alert()).length, 1);
  assert.equal(read(alert({ expires: null }))[0].to, null);
});

test('Kaputte Antwort ist ein Fehler und nicht „keine Warnungen“', () => {
  assert.throws(() => readAlerts({}, NOW));
  assert.throws(() => readAlerts(null, NOW));
  assert.throws(() => readAlerts({ error: 'x' }, NOW));
  assert.deepEqual(readAlerts({ alerts: [] }, NOW), []);
});

test('Ortsname: Stadtteil wird Stadt, amtliche Zusätze fallen weg', () => {
  assert.equal(placeName({ warn_cell_id: 709564001, name: 'Nürnberg-Mitte', district: 'Nürnberg' }), 'Nürnberg');
  assert.equal(placeName({ warn_cell_id: 803153016, name: 'Stadt Goslar', district: 'Goslar' }), 'Goslar');
  assert.equal(placeName({ warn_cell_id: 1, name: 'Große Kreisstadt Dachau' }), 'Dachau');
  assert.equal(placeName({ warn_cell_id: 1, name: 'Stadtlohn' }), 'Stadtlohn', 'nur ganze Wörter');
  assert.equal(placeName(null), null);
});
