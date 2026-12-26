/*
 * Regenradar auf der Karte.
 *   Umgebung: Radar des Deutschen Wetterdienstes, 150 km um den Ort, eine halbe Stunde zurück bis zwei Stunden voraus
 *   Weltweit: RainViewer (USA), die letzten zwei Stunden, gröber und ohne Vorhersage. Erst nach einem Tipp auf „Laden“.
 * Die Kartenbibliothek (vendor/leaflet) wird erst geladen, wenn der Abschnitt ins Bild kommt.
 */
import { radar as loadRadar, worldRadar } from './api.js';
import { h, icon } from './dom.js';
import { clock } from './format.js';
import { boundsAround, canUnpack, paint, readRadar, warpMap } from './radar-data.js';

const RADIUS = 150000;
const SIZE = 640;
const FRESH = 4 * 60000;

let library = null;
/** Leaflet einmal laden. Schlägt es fehl, darf es beim nächsten Mal neu versucht werden. */
function loadLibrary() {
  library ??= new Promise((resolve, reject) => {
    const script = h('script', { src: 'vendor/leaflet/leaflet.js', onload: () => resolve(window.L), onerror: () => reject(new Error('Karte nicht geladen')) });
    document.head.append(h('link', { rel: 'stylesheet', href: 'vendor/leaflet/leaflet.css' }), script);
  }).catch((error) => {
    library = null;
    throw error;
  });
  return library;
}

const link = (href, text) => `<a href="${href}">${text}</a>`;
const CREDIT = {
  map: `© ${link('https://www.bkg.bund.de/', 'BKG')} (${new Date().getFullYear()}) ${link('https://www.govdata.de/dl-de/by-2-0', 'dl-de/by-2-0')}, ${link('https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_topplusopen.html', 'Datenquellen')}`,
  near: `Radar: ${link('https://www.dwd.de/', 'DWD')}`,
  world: `Radar: ${link('https://www.rainviewer.com/', 'RainViewer')}`,
};

/**
 * onsource('near' | 'world') wird gerufen, wenn jemand umschaltet,
 * onallow(true | false), wenn jemand dem weltweiten Radar zustimmt oder die Zustimmung zurücknimmt. Danach muss show() folgen.
 */
export function createRadar(box, { onsource, onallow }) {
  let L = null;
  let map = null;
  let pin = null;
  let layer = null; // Ebene der Umgebung
  let shown = null; // { key, source, at, frames, start, draw }
  let index = 0;
  let timer = null;
  let turn = 0;
  let wish = null; // letzter Aufruf von show()

  const mapBox = h('div', { class: 'map' });
  const enlarge = h('button', { class: 'enlarge', type: 'button', 'aria-label': 'Karte vergrößern', onclick: () => resize(!box.classList.contains('full')) }, icon('bigger'));
  const play = h('button', { class: 'round', type: 'button', 'aria-label': 'Abspielen', onclick: () => (timer ? stop() : start()) }, icon('play'));
  const when = h('p', { class: 'when', 'aria-live': 'off' }, 'Radar wird geladen …');
  const slider = h('input', { type: 'range', min: 0, max: 0, value: 0, 'aria-label': 'Zeitpunkt', oninput: () => { stop(); showFrame(Number(slider.value)); } });
  const legend = h('div', { class: 'legend' }, h('span', {}, 'leicht'), h('div', {}, ...[1, 2, 3, 4, 5].map((n) => h('i', { class: `s${n}` }))), h('span', {}, 'stark'));
  const note = h('p', { class: 'note' });
  const ask = h('div', { class: 'ask' }, h('p', {}, 'Das weltweite Radar kommt von RainViewer aus den USA. Beim Laden erfährt der Dienst deine IP-Adresse und den Kartenausschnitt.'),
    h('button', { class: 'small', type: 'button', onclick: () => onallow(true) }, 'Weltweites Radar laden'));
  const quit = h('button', { class: 'plainlink', type: 'button', onclick: () => onallow(false) }, 'Nicht mehr laden');
  const choice = h('div', { class: 'choice', role: 'group', 'aria-label': 'Ausschnitt' }, ...[['near', 'Umgebung'], ['world', 'Weltweit']]
    .map(([source, text]) => h('button', { type: 'button', 'data-source': source, onclick: () => onsource(source) }, text)));
  box.replaceChildren(h('div', { class: 'mapframe' }, mapBox), h('div', { class: 'player' }, play, h('div', {}, when, slider)), legend, note, quit, ask, choice);
  setReady(false);

  function setReady(ready) {
    play.disabled = slider.disabled = !ready;
    if (!ready) legend.hidden = true;
    ask.hidden = quit.hidden = true;
    note.textContent = '';
  }

  function setIcon(button, name, label) {
    button.replaceChildren(icon(name));
    button.setAttribute('aria-label', label);
  }

  /* ---------- Abspielen ---------- */

  function stop() {
    clearTimeout(timer);
    timer = null;
    setIcon(play, 'play', 'Abspielen');
  }
  function start() {
    if (!shown || shown.frames.length < 2) return;
    setIcon(play, 'pause', 'Anhalten');
    const atEnd = () => index >= shown.frames.length - 1;
    const next = () => {
      showFrame(atEnd() ? 0 : index + 1);
      // Eine Sekunde zeigt zehn Minuten, so lässt sich die Uhrzeit mitlesen: in der Umgebung zwei Bilder, weltweit eins
      timer = setTimeout(next, atEnd() ? 2500 : shown.source === 'near' ? 500 : 1000);
    };
    if (atEnd()) next(); else timer = setTimeout(next, 250);
  }
  function showFrame(i) {
    if (!shown) return;
    index = i;
    const { frames, start: current, source } = shown;
    const time = `${clock(frames[i].time, wish.zone)} Uhr`;
    const kind = i === current ? (source === 'near' ? 'jetzt' : 'zuletzt gemessen') : frames[i].forecast ? 'Vorhersage' : 'gemessen';
    when.replaceChildren(time, h('span', {}, `, ${kind}`));
    slider.value = i;
    slider.setAttribute('aria-valuetext', `${time}, ${kind}`);
    shown.draw(i);
  }

  /* ---------- Karte ---------- */

  function resize(full) {
    box.classList.toggle('full', full);
    setIcon(enlarge, full ? 'smaller' : 'bigger', full ? 'Karte verkleinern' : 'Karte vergrößern');
    // Klein: Ein Finger scrollt die Seite, zwei Finger bewegen die Karte. Groß: Die Karte gehört ganz dem Finger.
    if (full || !L.Browser.mobile) map.dragging.enable(); else map.dragging.disable();
    if (full) map.scrollWheelZoom.enable(); else map.scrollWheelZoom.disable();
    map.invalidateSize();
  }
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && box.classList.contains('full')) resize(false); });

  function createMap(place) {
    map = L.map(mapBox, { zoomControl: false, attributionControl: false, scrollWheelZoom: false, dragging: !L.Browser.mobile, minZoom: 3, maxZoom: 11, zoomSnap: 0.5, maxBoundsViscosity: 1 });
    map.setView([place.lat, place.lon], 8);
    if (!L.Browser.mobile) L.control.zoom({ position: 'topleft', zoomInTitle: 'Näher', zoomOutTitle: 'Weiter weg' }).addTo(map);
    L.control.attribution({ prefix: false }).addTo(map).addAttribution(CREDIT.map);
    L.tileLayer('https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web_light_grau/default/WEBMERCATOR/{z}/{y}/{x}.png', { className: 'basemap', maxZoom: 18 }).addTo(map);
    map.createPane('pin').style.zIndex = 450; // über dem Regen
    pin = L.circleMarker([place.lat, place.lon], { pane: 'pin', className: 'here', radius: 7, interactive: false }).addTo(map);
    mapBox.append(enlarge);
  }

  function clearFrames() {
    stop();
    if (layer) map.removeLayer(layer);
    shown?.tiles?.forEach((t) => map.removeLayer(t));
    map.attributionControl.removeAttribution(CREDIT.near).removeAttribution(CREDIT.world);
    layer = null;
    shown = null;
  }

  /* ---------- Quellen ---------- */

  const stepColours = () => {
    const style = getComputedStyle(document.documentElement);
    return [1, 2, 3, 4, 5].map((n) => { const hex = style.getPropertyValue(`--r${n}`).trim(); return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); });
  };

  async function near(place, now) {
    const data = await readRadar(await loadRadar(place, now, { distance: RADIUS, before: 35 }));
    const bounds = boundsAround(place, RADIUS);
    const warp = warpMap(data, bounds, SIZE);
    const canvas = h('canvas', { width: SIZE, height: SIZE });
    const context = canvas.getContext('2d');
    const image = context.createImageData(SIZE, SIZE);
    const current = Math.max(0, data.frames.findLastIndex((f) => !f.forecast));
    const wet = data.frames.some((f) => f.values.reduce((sum, v) => sum + (v >= 2), 0) > 30);
    return {
      frames: data.frames,
      start: current,
      text: wet ? '' : 'Auf dem Radar ist zurzeit kein Regen zu sehen.',
      add: () => { layer = L.svgOverlay(canvas, bounds, { opacity: 0.86, interactive: false }).addTo(map); map.attributionControl.addAttribution(CREDIT.near); },
      draw: (i) => { paint(data, data.frames[i], warp, stepColours(), image.data); context.putImageData(image, 0, 0); },
    };
  }

  async function world() {
    const frames = await worldRadar();
    if (!frames.length) throw new Error('Keine Radarbilder');
    const tiles = frames.map((f) => L.tileLayer(f.url, { maxNativeZoom: 7, maxZoom: 11, opacity: 0, zIndex: 10 }));
    return {
      frames,
      tiles,
      start: frames.length - 1,
      text: 'Gröberes Bild ohne Vorhersage, dafür rund um die Welt.',
      add: () => map.attributionControl.addAttribution(CREDIT.world),
      // Nur das gezeigte und das nächste Bild laden, nicht alle auf einmal
      draw: (i) => tiles.forEach((t, j) => {
        if ((j === i || j === (i + 1) % tiles.length) && !map.hasLayer(t)) t.addTo(map);
        t.setOpacity(j === i ? 0.75 : 0);
      }),
    };
  }

  /**
   * Radar für einen Ort zeigen oder auffrischen. inside: Der Ort liegt in Deutschland.
   * Karte und Zoom bleiben beim Auffrischen, wo sie sind, und springen nur bei einem neuen Ort.
   * request: { place, zone, inside, source, allowed } – allowed: Zustimmung zum weltweiten Radar
   */
  async function show(request) {
    wish = request;
    const { place, inside, allowed } = request;
    const source = inside && request.source === 'near' && canUnpack() ? 'near' : 'world';
    const key = `${source}|${place.lat}|${place.lon}`;
    if (shown?.key === key && Date.now() - shown.at < FRESH && (source === 'near' || allowed)) return;
    const mine = ++turn;
    choice.hidden = !inside || !canUnpack();
    [...choice.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.source === source));
    if (shown?.key !== key) when.textContent = 'Radar wird geladen …';
    try {
      L = await loadLibrary();
      if (!map) createMap(place);
      if (map.place !== `${place.lat}|${place.lon}`) {
        map.place = `${place.lat}|${place.lon}`;
        map.setView([place.lat, place.lon], 8);
        pin.setLatLng([place.lat, place.lon]);
      }
      if (source === 'world' && !allowed) {
        clearFrames();
        setReady(false);
        ask.hidden = false;
        when.textContent = inside ? 'Weltweites Radar' : 'Hier misst der Deutsche Wetterdienst nicht';
        return;
      }
      const result = source === 'near' ? await near(place, Date.now()) : await world();
      if (mine !== turn) return;
      const position = shown?.key === key && index !== shown.start ? shown.frames[index]?.time : null; // gewählten Zeitpunkt behalten
      clearFrames();
      shown = { ...result, key, source, at: Date.now() };
      shown.add();
      setReady(true);
      legend.hidden = source !== 'near';
      quit.hidden = source !== 'world';
      note.textContent = result.text;
      slider.max = result.frames.length - 1;
      const kept = position == null ? -1 : result.frames.findIndex((f) => f.time === position);
      showFrame(kept < 0 ? result.start : kept);
    } catch {
      if (mine !== turn) return;
      if (shown?.key === key) return; // altes Bild ist besser als keines
      if (map) clearFrames();
      if (!map) mapBox.replaceChildren(h('div', { class: 'hint' }, 'Die Karte konnte nicht geladen werden.'));
      setReady(false);
      when.textContent = 'Radar gerade nicht erreichbar';
    }
  }

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (shown) shown.draw(index); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) stop(); });
  new IntersectionObserver(([entry]) => { if (!entry.isIntersecting && timer) stop(); }).observe(mapBox);

  return { show };
}
