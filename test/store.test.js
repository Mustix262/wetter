import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, keyOf } from '../js/store.js';
import { NUERNBERG } from './helpers.js';

const HAMBURG = { name: 'Hamburg', sub: '', lat: 53.55, lon: 9.99 };
const PRAG = { name: 'Prag', sub: 'Tschechien', lat: 50.088, lon: 14.42 };

/** Ersatz für localStorage. room: Platz in Zeichen, darüber wirft er wie der echte */
function memory(content = {}, room = Infinity) {
  const values = new Map(Object.entries(content).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (value.length > room) throw new Error('QuotaExceededError');
      values.set(key, value);
    },
  };
}

test('Merken, vergessen und an derselben Stelle wiederherstellen', () => {
  const storage = memory();
  const store = createStore(storage);
  [NUERNBERG, HAMBURG, PRAG].forEach((p) => store.add(p));
  store.add({ ...HAMBURG, name: 'Noch mal Hamburg' });
  assert.equal(store.places.length, 3, 'kein Ort doppelt');
  const position = store.remove(HAMBURG);
  assert.equal(store.has(HAMBURG), false);
  store.add(HAMBURG, position);
  assert.deepEqual(createStore(storage).places.map((p) => p.name), ['Nürnberg', 'Hamburg', 'Prag'], 'auch nach einem Neustart');
});

test('Alte Fassung: Orte werden übernommen, alte Einträge bleiben unverändert', () => {
  const old = {
    wx_places: [{ name: 'Nürnberg', sub: 'Bayern', lat: 49.4542, lon: 11.0775 }, { name: 'Hamburg', lat: '53.55', lon: '9.99' }],
    wx_last: { name: 'Hamburg', sub: '', lat: 53.55, lon: 9.99, gps: false },
    wx_radarSrc: 'rv',
  };
  const storage = memory(old);
  const store = createStore(storage);
  assert.deepEqual(store.places.map((p) => p.name), ['Nürnberg', 'Hamburg']);
  assert.equal(store.places[1].lat, 53.55, 'Text wird zur Zahl');
  assert.equal(store.current.name, 'Hamburg');
  assert.equal(store.worldAllowed, false, 'alte Radar-Auswahl ist keine Zustimmung');
  store.add(PRAG);
  assert.deepEqual(JSON.parse(storage.getItem('wx_places')), old.wx_places);
  assert.equal(createStore(storage).places.length, 3, 'danach zählt der neue Speicher');
});

test('Unbrauchbarer Speicher: leer starten statt abstürzen', () => {
  for (const broken of ['{kaputt', 'null', '[]', '"text"', '{"places":"nein","current":7}', '{"places":[null,{"name":"x"},{"lat":"abc","lon":1},{"lat":999,"lon":1}]}']) {
    const store = createStore(memory({ 'wetter.v1': broken }));
    assert.deepEqual(store.places, []);
    assert.equal(store.current, null);
  }
  const locked = { getItem() { throw new Error('gesperrt'); }, setItem() { throw new Error('gesperrt'); } };
  const store = createStore(locked);
  assert.equal(store.add(NUERNBERG), false, 'meldet, dass es nicht gespeichert werden konnte');
  assert.equal(store.places.length, 1, 'gilt aber, solange die Seite offen ist');
});

test('Eigener Standort bleibt als Reiter, bis man ihn vergisst', () => {
  const storage = memory();
  const store = createStore(storage);
  store.setCurrent({ ...NUERNBERG, gps: true });
  store.setCurrent(HAMBURG);
  assert.equal(createStore(storage).here.name, 'Nürnberg');
  assert.equal(store.current.gps, undefined);
  store.forgetHere();
  assert.equal(createStore(storage).here, null);
  store.add({ ...NUERNBERG, gps: true });
  assert.equal(store.places[0].gps, undefined, 'gemerkt wird ein fester Ort');
});

test('Zustimmung zum weltweiten Radar gilt nur ausdrücklich und lässt sich zurücknehmen', () => {
  const storage = memory();
  const store = createStore(storage);
  store.setRadar('world');
  assert.equal(store.worldAllowed, false);
  store.allowWorld(true);
  assert.equal(createStore(storage).worldAllowed, true);
  store.allowWorld(false);
  assert.equal(createStore(storage).worldAllowed, false);
  assert.equal(createStore(memory({ 'wetter.v1': { worldAllowed: 'ja' } })).worldAllowed, false);
});

test('Wetterdaten: je Ort und Teil, höchstens acht Orte, der älteste fliegt raus', () => {
  const store = createStore(memory());
  assert.deepEqual(store.cached(NUERNBERG), {});
  store.remember(NUERNBERG, 'forecast', { a: 1 }, 1000);
  store.remember(NUERNBERG, 'air', { b: 2 }, 1001);
  assert.deepEqual(store.cached(NUERNBERG).forecast, { raw: { a: 1 }, at: 1000 });
  assert.equal(store.cached(NUERNBERG).air.at, 1001);
  for (let i = 0; i < 8; i++) store.remember({ lat: i, lon: i }, 'forecast', { i }, 2000 + i);
  assert.deepEqual(store.cached(NUERNBERG), {});
  assert.equal(store.cached({ lat: 7, lon: 7 }).forecast.raw.i, 7);
});

test('Speicher voll: Der aktuelle Ort bleibt, die anderen weichen', () => {
  const store = createStore(memory({}, 260));
  const big = 'x'.repeat(150);
  store.remember(NUERNBERG, 'forecast', big, 1);
  assert.equal(store.remember(HAMBURG, 'forecast', big, 2), true);
  assert.equal(store.cached(HAMBURG).forecast.raw, big);
  assert.deepEqual(store.cached(NUERNBERG), {});
});

test('Schlüssel im Speicher beginnen mit „wetter.“, weil andere Apps dieselbe Adresse nutzen', () => {
  const storage = memory();
  const store = createStore(storage);
  store.add(NUERNBERG);
  store.remember(NUERNBERG, 'forecast', {}, 1);
  assert.ok([...storage.values.keys()].every((key) => key.startsWith('wetter.')));
  assert.equal(keyOf(NUERNBERG), '49.454,11.078');
});
