import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../js/api.js';
import { MODEL_IDS } from '../js/mix.js';
import { NUERNBERG } from './helpers.js';

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; mock.timers.reset(); });

/** Ersatz für das Internet: answers sind der Reihe nach JSON-Werte, Fehlernummern oder 'aus' */
function pretend(...answers) {
  const asked = [];
  globalThis.fetch = async (url, options) => {
    asked.push({ url: new URL(url), options });
    const answer = answers[Math.min(asked.length, answers.length) - 1];
    if (answer === 'aus') throw new TypeError('Failed to fetch');
    if (typeof answer === 'number') return new Response('{}', { status: answer });
    return Response.json(answer);
  };
  return asked;
}
const kind = (expected) => (error) => error instanceof api.ServiceError && error.kind === expected;

/** Vorhersage: own und others sind die Antworten auf die beiden Anfragen, der Reihe nach */
function pretendForecast(own, others) {
  const asked = { own: [], others: [] };
  globalThis.fetch = async (url, options) => {
    const [list, answers] = new URL(url).searchParams.has('models') ? [asked.others, others] : [asked.own, own];
    list.push({ url: new URL(url), options });
    const answer = answers[Math.min(list.length, answers.length) - 1];
    return typeof answer === 'number' ? new Response('{}', { status: answer }) : Response.json(answer);
  };
  return asked;
}

test('Vorhersage: richtige Adresse, keine Cookies, keine Herkunft, dazu die anderen Modelle für denselben Zeitraum', async () => {
  const asked = pretendForecast([{ ok: 1 }], [{ hourly: { time: [1] } }]);
  assert.deepEqual(await api.forecast(NUERNBERG), { ok: 1, models: { time: [1] } });
  for (const { url, options } of [...asked.own, ...asked.others]) {
    assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
    const wanted = { latitude: '49.4542', longitude: '11.0775', timezone: 'auto', timeformat: 'unixtime', past_days: '1', forecast_days: '7' };
    assert.deepEqual(Object.fromEntries(Object.keys(wanted).map((key) => [key, url.searchParams.get(key)])), wanted);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
  }
  assert.deepEqual(asked.others[0].url.searchParams.get('models').split(','), MODEL_IDS);
  assert.deepEqual(await (pretendForecast([{ ok: 1 }], [{ quatsch: 1 }]), api.forecast(NUERNBERG)), { ok: 1, models: null });
});

test('Hakt der Dienst kurz, wird genau einmal wiederholt', async () => {
  const asked = pretendForecast([502, { ok: 1 }], [503, { hourly: { time: [1] } }]);
  assert.deepEqual(await api.forecast(NUERNBERG), { ok: 1, models: { time: [1] } });
  assert.deepEqual([asked.own.length, asked.others.length], [2, 2]);
  const down = pretendForecast([500], [500]);
  await assert.rejects(api.forecast(NUERNBERG), kind('server'));
  assert.equal(down.own.length, 2);
});

test('Lehnt der Dienst ab (Modell umbenannt, zu viele Anfragen), wird nicht wiederholt, und die Vorhersage kommt trotzdem', async () => {
  const asked = pretendForecast([{ ok: 1 }], [400]);
  assert.deepEqual(await api.forecast(NUERNBERG), { ok: 1, models: null });
  assert.equal(asked.others.length, 1);
  const refused = pretendForecast([429], [429]);
  await assert.rejects(api.forecast(NUERNBERG), kind('refused'));
  assert.equal(refused.own.length, 1);
});

test('Antworten die anderen Modelle gar nicht, wartet niemand lange auf sie', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.fetch = (url, { signal }) => (new URL(url).searchParams.has('models')
    ? new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); })
    : Promise.resolve(Response.json({ ok: 1 })));
  const answer = api.forecast(NUERNBERG);
  await new Promise((resolve) => setImmediate(resolve)); // die eigene Antwort ist da, ab jetzt läuft die Uhr
  mock.timers.tick(2500);
  assert.deepEqual(await answer, { ok: 1, models: null });
});

test('Antwortet ein Dienst gar nicht, bricht die Anfrage nach 12 Sekunden ab', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.fetch = (url, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
  const request = assert.rejects(api.air(NUERNBERG), kind('timeout'));
  mock.timers.tick(12000);
  await request;
});

test('Warnungen: Ort im Ausland ist kein Fehler des Dienstes und wird nicht wiederholt', async () => {
  const asked = pretend(404);
  await assert.rejects(api.alerts({ lat: 50.09, lon: 14.42 }), kind('outside'));
  assert.equal(asked.length, 1);
});

test('Radar: Zeiten auf volle fünf Minuten abgerundet', async () => {
  const asked = pretend({});
  await api.radar(NUERNBERG, Date.UTC(2026, 5, 14, 12, 7, 30), { distance: 5000, before: 10 });
  assert.equal(asked[0].url.searchParams.get('date'), '2026-06-14T11:55Z');
  assert.equal(asked[0].url.searchParams.get('last_date'), '2026-06-14T14:10Z');
});

test('Temperaturen aller Orte in einer Anfrage, auch bei nur einem Ort', async () => {
  const asked = pretend([{ current: { temperature_2m: 1 } }, { current: { temperature_2m: 2 } }]);
  assert.deepEqual((await api.temperatures([NUERNBERG, { lat: 53.55, lon: 9.99 }])).map((c) => c.temperature_2m), [1, 2]);
  assert.equal(asked[0].url.searchParams.get('latitude'), '49.4542,53.55');
  pretend({ current: { temperature_2m: 3 } });
  assert.equal((await api.temperatures([NUERNBERG]))[0].temperature_2m, 3);
  const none = pretend({});
  assert.deepEqual(await api.temperatures([]), []);
  assert.equal(none.length, 0);
});

test('Weltweites Radar: Bilder mit Kachel-Adresse', async () => {
  pretend({ host: 'https://tilecache.rainviewer.com', radar: { past: [{ time: 100, path: '/v2/radar/100' }], nowcast: [] } });
  assert.deepEqual(await api.worldRadar(), [{ time: 100000, url: 'https://tilecache.rainviewer.com/v2/radar/100/256/{z}/{x}/{y}/2/1_1.png' }]);
});

const hit = (name, country_code, population, more = {}) => ({ name, country_code, country: { DE: 'Deutschland', PL: 'Polen', AT: 'Österreich' }[country_code], population, latitude: 1, longitude: 2, ...more });

test('Ortssuche: erst Orte, die so heißen, dann deutsche, dann große', () => {
  const results = [hit('Wejherowo', 'PL', 47000), hit('Neustadt', 'DE', 11000, { admin1: 'Hessen' }), hit('Neustadt an der Weinstraße', 'DE', 53000, { admin1: 'Rheinland-Pfalz' }), hit('Neustadtl', 'AT', 2000)];
  assert.deepEqual(api.sortPlaces({ results }, 'neustadt').map((p) => p.name), ['Neustadt an der Weinstraße', 'Neustadt', 'Neustadtl', 'Wejherowo']);
  assert.equal(api.sortPlaces({ results: [hit('Nürnberg', 'DE', 500000)] }, 'nurnberg').length, 1);
});

test('Ortssuche: gleiche Namen im selben Land bekommen den Kreis dazu', () => {
  const results = [hit('Neustadt', 'DE', 3, { admin1: 'Bayern', admin3: 'Kreis A' }), hit('Neustadt', 'DE', 2, { admin1: 'Bayern', admin3: 'Kreis B' }), hit('Neustadt', 'DE', 1, { admin1: 'Hessen', admin3: 'Kreis C' })];
  assert.deepEqual(api.sortPlaces({ results }, 'Neustadt').map((p) => p.sub), ['Kreis A, Bayern, Deutschland', 'Kreis B, Bayern, Deutschland', 'Hessen, Deutschland']);
  assert.deepEqual(api.sortPlaces({}, 'xyz'), [], 'keine Treffer');
});
