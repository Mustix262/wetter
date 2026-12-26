/*
 * Start und Ablauf: welcher Ort gezeigt wird, wann geladen wird und was auf Tippen passiert.
 * Aussehen der Abschnitte: views.js · Anfragen: api.js · Speicher: store.js
 */
import * as api from './api.js';
import { readAir } from './air.js';
import { $, h, icon } from './dom.js';
import { drawFall } from './fall.js';
import { HOUR, capital, clock, clockHours, dayAndTime, dayName, dayOffset, degrees } from './format.js';
import { hourText } from './chart.js';
import { weatherIcon } from './icons.js';
import { fallKind, trustRadar } from './nowcast.js';
import { outlook } from './outlook.js';
import { createRadar } from './radar.js';
import { rainAt, readRadar } from './radar-data.js';
import { drawScene, landScale } from './scene.js';
import { createStore, keyOf } from './store.js';
import * as views from './views.js';
import { placeName, readAlerts } from './warnings.js';
import { currentWeather, daysFrom, hourAt, hoursFrom, readForecast } from './weather.js';

const MINUTE = 60000;
const REFRESH_AFTER = 10 * MINUTE;
const RETRY_AFTER = 3 * MINUTE; // antwortet ein Dienst nicht, wird er nicht jede Minute neu gefragt

function openStorage() {
  try {
    localStorage.getItem('wetter.v1');
    return localStorage;
  } catch { // Speicher gesperrt: Die App läuft trotzdem, merkt sich nur nichts
    const values = new Map();
    return { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
  }
}
const store = createStore(openStorage());

const LOADING = { state: 'loading', list: [], at: 0 };
const app = {
  place: null, data: null, dataAt: 0, alerts: LOADING, air: null, steps: null,
  failed: false, loading: false, turn: 0, askedAt: 0, picked: null, locatedAt: 0,
};
let hoursChart = null;
let hoursKey = ''; // Daten und Stunde, die das Diagramm gerade zeigt
let radar = null;

/* ---------- Himmel ---------- */

function paintSky(weather, time, zone) {
  const box = $('scene');
  const root = document.documentElement;
  const width = box.clientWidth;
  root.style.setProperty('--land', landScale(width).toFixed(3));
  const height = box.clientHeight;
  const top = parseFloat(getComputedStyle(box.querySelector('.head')).paddingTop) - 8;
  const place = app.place ?? { lat: 50.6, lon: 10 };
  const { svg, colours, mood } = drawScene({ ...weather, time, lat: place.lat, lon: place.lon, hour: zone && clockHours(time, zone) }, { width, height, top });
  $('sky').innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${svg}</svg>`;
  root.style.setProperty('--sky', colours.sky[0]);
  root.style.setProperty('--ground', colours.land[2]);
  document.querySelector('meta[name="theme-color"]').content = colours.sky[0];
  paintFall(mood);
}

function paintFall(mood) {
  const fall = drawFall(mood);
  const key = fall ? `${fall.kind}|${fall.slant}|${fall.layers[1].svg.length}` : '';
  const box = $('fall');
  if (box.dataset.key === key) return; // sonst würde der Regen bei jedem Auffrischen neu anlaufen
  box.dataset.key = key;
  if (!fall) return box.replaceChildren();
  const sheet = h('b', {}, ...fall.layers.map(({ svg, seconds }) => {
    const layer = h('i');
    layer.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    layer.style.animationDuration = `${seconds}s`;
    return layer;
  }));
  sheet.style.transform = `rotate(${fall.slant}deg)`;
  box.replaceChildren(sheet);
}

/* ---------- Anzeige ---------- */

/** Radar gilt nur in Deutschland: Jenseits davon meldet es immer „kein Regen“. */
const radarSteps = () => (app.alerts.state === 'ok' && app.steps?.length ? app.steps : null);

const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone;
const unreachable = () => app.failed || navigator.onLine === false;
const reachesAhead = (data) => hoursFrom(data, Date.now(), 25).length > 3; // sonst sind gespeicherte Daten zu alt, um noch etwas zu zeigen

/** „Stand 14:05“ in der Zeit des Handys. Ist es am Ort gerade anders spät, steht das dabei. */
function standText(now) {
  const day = dayOffset(app.dataAt, HOME, now) === 0 ? '' : `${dayName(app.dataAt, HOME, now)} `;
  const there = clock(now, app.data.zone);
  return `${unreachable() ? 'Keine Verbindung, Stand ' : 'Stand '}${day}${clock(app.dataAt, HOME)}${there === clock(now, HOME) ? '' : `, dort ist es ${there}`}`;
}

/** Alles, was sich mit der Minute ändert: Kopf und Regen in den nächsten zwei Stunden */
function renderNow() {
  const now = Date.now();
  const { data } = app;
  const { zone } = data;
  const radar = radarSteps();
  const weather = trustRadar(currentWeather(data, now), radar ?? [], now, fallKind(data, now), hourAt(data, now));
  const { days } = daysFrom(data, now);
  views.showSoon(outlook(data, now, { current: weather, radar }), now, zone);
  if (app.picked) {
    views.showNow(app.picked, { stand: capital(dayAndTime(app.picked.time, zone, now)), today: null });
    paintSky(app.picked, app.picked.time + 30 * MINUTE, zone);
  } else {
    views.showNow(weather, { stand: standText(now), today: days[0] });
    paintSky(weather, now, zone);
  }
  document.title = `${degrees(weather.temp)} ${app.place.name} – Wetter`;
  return { weather, days, now, zone };
}

function render() {
  if (app.data && !reachesAhead(app.data)) app.data = null;
  const { place, data } = app;
  $('welcome').hidden = Boolean(place);
  $('bar').hidden = $('now').hidden = !place;
  $('content').hidden = !data;
  document.body.classList.toggle('loading', app.loading);
  if (!place) return paintSky({ code: 0, cloud: 0, wind: 14, windFrom: 250, temp: 20 }, Date.UTC(2026, 5, 21, 13), 'Europe/Berlin'); // zur Begrüßung immer Sommer

  const here = place.gps ? place : store.here;
  const visiting = !place.gps && !store.has(place) ? place : null; // gerade gesucht, aber nicht gemerkt
  views.showPlaces([here, visiting, ...store.places].filter(Boolean), place, (p) => { show(p); if (p.gps) locate({ quiet: true }); });
  views.showStar(store.has(place), place.name);
  $('title').textContent = `Wetter in ${place.name}`;

  $('refresh').hidden = $('temp').hidden = !data;
  $('retry').hidden = Boolean(data) || !unreachable();
  if (!data) {
    document.title = `${place.name} – Wetter`;
    $('cond').textContent = unreachable() ? 'Keine Wetterdaten' : 'Wetter wird geladen …';
    $('feels').textContent = navigator.onLine === false ? 'Du bist gerade offline.' : app.failed ? 'Der Wetterdienst antwortet gerade nicht.' : '';
    return paintSky({ code: 0, cloud: 0, wind: 10, windFrom: 250, temp: 15 }, Date.now(), null);
  }

  $('refresh').setAttribute('aria-label', `${standText(Date.now())}, neu laden`);
  const redraw = keyNow() !== hoursKey; // gleiche Daten nicht neu zeichnen, sonst reißt das Streichen mit dem Finger ab
  if (redraw) app.picked = null;
  const { weather, days, now, zone } = renderNow();
  views.showWarnings(app.alerts, now, zone);
  if (redraw) renderHours(now, zone);
  views.showDays(days, data, now);
  views.showFacts(weather, data, days[0], now);
  views.showAir(app.air);
  refreshRadar();
}

/* ---------- Stunden: Beim Ziehen zeigt der Himmel oben die gewählte Stunde ---------- */

let backTimer = null;
const HINT = 'Streiche über das Diagramm für Einzelheiten.';

const keyNow = () => `${app.dataAt}|${Math.floor(Date.now() / HOUR)}`;

function renderHours(now, zone) {
  hoursKey = keyNow();
  const hours = hoursFrom(app.data, now, 25);
  hoursChart?.destroy();
  $('to-now').hidden = true;
  $('readout').textContent = HINT;
  hoursChart = views.hoursView($('hours'), hours, {
    zone, now, days: app.data.days, onpick: (i) => {
      app.picked = i == null ? null : hours[i];
      $('readout').textContent = i == null ? HINT : hourText(hours[i], zone);
      $('to-now').hidden = i == null;
      renderNow();
      clearTimeout(backTimer);
      if (i != null) backTimer = setTimeout(backToNow, 25000); // damit niemand später die falsche Stunde für „jetzt“ hält
    },
  });
  views.showHoursTable(hours.slice(0, 24), zone, now);
}

function backToNow() {
  clearTimeout(backTimer);
  if (!app.picked) return;
  app.picked = null;
  hoursChart?.clear();
  $('readout').textContent = HINT;
  $('to-now').hidden = true;
  renderNow();
}

/* ---------- Laden ---------- */

const MAX_AGE = { alerts: 12 * 60 * MINUTE, air: 24 * 60 * MINUTE };

/** Gespeicherte Antwort lesen, falls vorhanden, jung genug und heil. */
function fromCache(cached, part, read) {
  const entry = cached[part];
  if (!entry || Date.now() - entry.at > (MAX_AGE[part] ?? Infinity)) return null;
  try {
    return { value: read(entry.raw), at: entry.at };
  } catch {
    return null;
  }
}

/** Ort zeigen: sofort mit gespeicherten Daten, dann frisch laden. Nie bleibt etwas vom vorigen Ort stehen. */
function show(place) {
  const cached = store.cached(place);
  const forecast = fromCache(cached, 'forecast', readForecast);
  const alerts = fromCache(cached, 'alerts', (raw) => readAlerts(raw, Date.now()));
  Object.assign(app, {
    place, failed: false, picked: null, steps: null,
    data: forecast?.value ?? null, dataAt: forecast?.at ?? 0,
    alerts: alerts ? { state: 'loading', list: alerts.value, at: alerts.at } : LOADING,
    air: fromCache(cached, 'air', readAir)?.value ?? null,
  });
  store.setCurrent(place);
  hoursKey = '';
  render();
  window.scrollTo({ top: 0 });
  return load();
}

async function load() {
  const { place } = app;
  const turn = ++app.turn;
  const current = () => turn === app.turn; // inzwischen anderer Ort oder neuer Versuch? Dann verwerfen
  const now = Date.now();
  app.askedAt = now;
  app.loading = true;
  document.body.classList.add('loading');

  const forecast = api.forecast(place).then((raw) => {
    const data = readForecast(raw);
    if (!current()) return;
    Object.assign(app, { data, dataAt: Date.now(), failed: false });
    store.remember(place, 'forecast', raw, Date.now());
  }).catch(() => { if (current()) app.failed = true; });

  const alerts = api.alerts(place).then((raw) => {
    const list = readAlerts(raw, Date.now());
    if (!current()) return;
    app.alerts = { state: 'ok', list, at: Date.now() };
    store.remember(place, 'alerts', raw, Date.now());
    const name = place.gps && placeName(raw.location);
    if (name && name !== place.name) {
      app.place = { ...place, name };
      store.setCurrent(app.place);
    }
  }).catch((error) => {
    if (current()) app.alerts = error.kind === 'outside' ? { state: 'outside', list: [], at: 0 } : { ...app.alerts, state: 'error' };
  });

  const point = api.radar(place, now, { distance: 5000, before: 10 }).then(readRadar).then((data) => {
    if (current()) app.steps = rainAt(data, place);
  }).catch(() => {}); // dann gilt die Vorhersage in Viertelstunden

  const air = api.air(place).then((raw) => {
    if (!current()) return;
    app.air = readAir(raw);
    store.remember(place, 'air', raw, Date.now());
  }).catch(() => {});

  // Zuerst zeigen, was wichtig ist. Warnungen und Radar kommen meist gleichzeitig, sonst dürfen sie nachkommen.
  await forecast;
  await Promise.race([Promise.all([alerts, point]), new Promise((resolve) => setTimeout(resolve, 600))]);
  if (current()) render();
  await Promise.all([alerts, point, air]);
  if (!current()) return;
  app.loading = false;
  render();
}

function refresh() {
  if (!app.place) return;
  load();
  if (app.place.gps && Date.now() - app.locatedAt > 30 * MINUTE) locate({ quiet: true });
}

/* ---------- Standort ---------- */

const near = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) < 0.03; // etwa 3 km

/** quiet: Es ist schon ein Ort zu sehen, der Standort wird nur nebenbei überprüft. Dann keine Meldung bei Fehlern. */
function locate({ quiet = false } = {}) {
  if (!navigator.geolocation) {
    if (!quiet) toast('Dieser Browser kennt keinen Standort.');
    return;
  }
  document.body.classList.add('loading');
  $('welcome-text').textContent = 'Standort wird gesucht …';
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    app.locatedAt = Date.now();
    // Auf zwei Stellen gerundet, also auf etwa einen Kilometer: genauer muss es kein Wetterdienst wissen
    const place = { name: 'Mein Standort', sub: '', lat: Number(coords.latitude.toFixed(2)), lon: Number(coords.longitude.toFixed(2)), gps: true };
    if (store.here && near(store.here, place)) place.name = store.here.name;
    document.body.classList.toggle('loading', app.loading);
    if (quiet && !app.place?.gps) return; // inzwischen einen anderen Ort gewählt
    if (!app.place?.gps || keyOf(app.place) !== keyOf(place)) show(place);
  }, (error) => {
    $('welcome-text').textContent = 'Für welchen Ort soll ich nachsehen?';
    document.body.classList.toggle('loading', app.loading);
    if (!quiet) toast(error.code === 1 ? 'Der Standort ist nicht erlaubt. Du kannst den Ort auch suchen.' : 'Der Standort ist gerade nicht zu finden.');
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * MINUTE });
}

/* ---------- Ortssuche und gemerkte Orte ---------- */

const finder = $('finder');
const query = $('query');
let searchTimer = null;
let listed = ''; // Suchwort, zu dem die Liste gerade passt

const entry = (place, { onclick, now }) => h('button', { class: 'entry', type: 'button', onclick },
  h('span', {}, h('b', {}, place.name), place.sub ? h('small', {}, place.sub) : null),
  now ? h('span', { svg: weatherIcon(now.weather_code, now.is_day, 32) }) : null,
  now ? h('span', { class: 'value' }, degrees(now.temperature_2m)) : null);
const choose = (place) => () => { finder.close(); show(place); };

function listPlaces(temperatures = []) {
  const { places } = store;
  listed = '';
  $('results').replaceChildren(
    h('ul', {}, h('li', {}, h('button', { class: 'entry', type: 'button', onclick: () => { finder.close(); locate(); } }, icon('here'), h('span', {}, h('b', {}, 'Meinen Standort verwenden'))),
      store.here ? h('button', { class: 'round', type: 'button', 'aria-label': 'Meinen Standort vergessen', onclick: () => { store.forgetHere(); afterPlaces(); } }, icon('close')) : null)),
    ...(places.length ? [h('h2', {}, 'Gemerkte Orte'), h('ul', {}, ...places.map((p, i) => h('li', {},
      entry(p, { onclick: choose(p), now: temperatures[i] }),
      h('button', { class: 'round', type: 'button', 'aria-label': `${p.name} vergessen`, onclick: () => { forget(p); listPlaces(temperatures.filter((_, j) => j !== i)); } }, icon('close')))))]
      : [h('p', { class: 'note' }, 'Gib oben einen Ort ein. Mit dem Stern merkst du ihn dir, dann steht er ganz oben zur Auswahl.')]));
}

function openFinder() {
  query.value = '';
  listPlaces();
  finder.showModal();
  finder.scrollTop = 0;
  query.focus();
  const asked = store.places.map(keyOf).join();
  api.temperatures(store.places).then((list) => { if (finder.open && !query.value.trim() && store.places.map(keyOf).join() === asked) listPlaces(list); }).catch(() => {});
}

async function search() {
  const text = query.value.trim();
  if (text.length < 2) return listPlaces();
  const wanted = () => query.value.trim() === text; // sonst schon weitergetippt
  const note = (words) => { if (wanted()) $('results').replaceChildren(h('p', { class: 'note' }, words)); };
  const slow = setTimeout(note, 500, 'Suche läuft …');
  try {
    const list = await api.search(text);
    if (!list.length) return note(`Keinen Ort mit dem Namen „${text}“ gefunden.`);
    if (!wanted()) return;
    $('results').replaceChildren(h('ul', {}, ...list.map((p) => h('li', {}, entry(p, { onclick: choose(p) })))));
    listed = text;
  } catch (error) {
    note(error.kind === 'offline' ? 'Du bist offline. Die Suche braucht Internet.' : 'Die Suche antwortet gerade nicht. Versuch es gleich noch einmal.');
  } finally {
    clearTimeout(slow);
  }
}

function forget(place) {
  const at = store.remove(place);
  toast(`${place.name} ist nicht mehr gemerkt.`, 'Rückgängig', () => { store.add(place, at); afterPlaces(); });
  afterPlaces();
}
function afterPlaces() {
  if (app.place) render();
  if (finder.open && !query.value.trim()) listPlaces();
}

function toggleStar() {
  const { place } = app;
  if (store.has(place)) return forget(place);
  if (!store.add(place)) toast('Merken geht nicht: Der Speicher des Browsers ist gesperrt oder voll.');
  else toast(`${place.name} ist gemerkt.`);
  render();
}

/* ---------- Kurze Meldung unten ---------- */

let toastTimer = null;
function toast(text, action = null, onaction = null) {
  const box = $('toast');
  (finder.open ? finder : document.body).append(box); // ein offener Dialog liegt über allem anderen
  box.replaceChildren(text, ...(action ? [h('button', { type: 'button', onclick: () => { box.classList.remove('on'); onaction(); } }, action)] : []));
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), action ? 7000 : 4000);
}

/* ---------- Radar: erst laden, wenn der Abschnitt näher kommt ---------- */

let radarWanted = false;
function refreshRadar() {
  if (!radarWanted || !app.data || app.alerts.state === 'loading') return;
  radar ??= createRadar($('radar-box'), {
    onsource: (source) => { store.setRadar(source); refreshRadar(); },
    onallow: (allowed) => { store.allowWorld(allowed); refreshRadar(); },
  });
  radar.show({ place: app.place, zone: app.data.zone, inside: app.alerts.state !== 'outside', source: store.radar, allowed: store.worldAllowed });
}
new IntersectionObserver(([seen], observer) => {
  if (!seen.isIntersecting) return;
  radarWanted = true;
  observer.disconnect();
  refreshRadar();
}, { rootMargin: '400px' }).observe($('radar'));

/* ---------- Bedienung ---------- */

$('refresh').addEventListener('click', () => { if (app.picked) backToNow(); else refresh(); });
$('retry').addEventListener('click', refresh);
$('to-now').addEventListener('click', backToNow);
$('star').addEventListener('click', toggleStar);
$('open-finder').addEventListener('click', openFinder);
$('close-finder').addEventListener('click', () => finder.close());
finder.addEventListener('close', () => document.body.append($('toast')));
$('welcome-here').addEventListener('click', () => locate());
$('welcome-search').addEventListener('click', openFinder);
query.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(search, query.value.trim().length < 2 ? 0 : 280);
});
query.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  clearTimeout(searchTimer);
  if (listed && listed === query.value.trim()) $('results').querySelector('.entry')?.click();
  else search();
});

let lastWidth = 0;
new ResizeObserver(() => {
  const width = $('scene').clientWidth * 10000 + $('scene').clientHeight;
  if (width === lastWidth) return;
  lastWidth = width;
  if (app.data) renderNow(); else render();
}).observe($('scene'));

const outdated = () => app.place && navigator.onLine !== false && Date.now() - app.dataAt > REFRESH_AFTER;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  backToNow();
  if (outdated()) refresh();
  else if (app.data) render();
});
window.addEventListener('online', () => { if (app.failed || outdated()) refresh(); });
setInterval(() => {
  if (document.hidden || !app.data) return;
  if (outdated() && !app.picked && Date.now() - app.askedAt > RETRY_AFTER) refresh();
  else if (keyNow() === hoursKey) renderNow();
  else render(); // eine neue Stunde hat begonnen
}, MINUTE);

/* ---------- Start ---------- */

const last = store.current;
if (!last) render();
else {
  show(last);
  if (last.gps) locate({ quiet: true });
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
