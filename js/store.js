/*
 * Speicher im Browser: gemerkte Orte, zuletzt gezeigter Ort und die letzten Wetterdaten für den Offline-Start.
 *
 * Unter derselben Adresse (mustix262.github.io) liegen noch andere Apps. Deshalb beginnt jeder Schlüssel mit „wetter.“.
 * Die alte Fassung der App hat „wx_…“ benutzt. Von dort werden die Orte einmalig übernommen, gelöscht wird dort nichts.
 */

const KEY = 'wetter.v1';
const CACHE = 'wetter.cache.v1';
const CACHED_PLACES = 8;

function read(storage, key) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null; // gesperrter Speicher oder kaputter Inhalt
  }
}
function write(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Schlüssel eines Ortes: auf etwa 100 m genau, so wie in der alten Fassung. */
export const keyOf = (place) => `${place.lat.toFixed(3)},${place.lon.toFixed(3)}`;

/** Nur brauchbare Orte durchlassen, egal was im Speicher steht. */
function cleanPlace(p) {
  const [lat, lon] = [Number(p?.lat), Number(p?.lon)];
  if (p?.lat == null || p?.lon == null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { name: String(p.name || 'Ohne Namen').slice(0, 80), sub: String(p.sub || '').slice(0, 120), lat, lon, ...(p.gps ? { gps: true } : {}) };
}
function cleanPlaces(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(cleanPlace).filter((p) => p && !p.gps && !seen.has(keyOf(p)) && seen.add(keyOf(p)));
}

function fromOldVersion(storage) {
  return { places: read(storage, 'wx_places'), current: read(storage, 'wx_last'), radar: read(storage, 'wx_radarSrc') === 'rv' ? 'world' : 'near' };
}

/** storage: localStorage oder im Test ein einfaches Ersatzobjekt */
export function createStore(storage) {
  const raw = read(storage, KEY) ?? fromOldVersion(storage);
  const state = {
    places: cleanPlaces(raw.places),
    current: cleanPlace(raw.current),
    here: cleanPlace(raw.here ?? (raw.current?.gps ? raw.current : null)), // letzter eigener Standort, bleibt als Reiter stehen
    radar: raw.radar === 'world' ? 'world' : 'near',
    worldAllowed: raw.worldAllowed === true,
  };
  const save = () => write(storage, KEY, state);
  const indexOf = (place) => state.places.findIndex((p) => keyOf(p) === keyOf(place));

  return {
    get places() { return state.places; },
    get current() { return state.current; },
    get here() { return state.here; },
    get radar() { return state.radar; },
    /** Hat jemand dem Laden von RainViewer (USA) zugestimmt? */
    get worldAllowed() { return state.worldAllowed; },
    allowWorld(allowed) { state.worldAllowed = allowed; return save(); },
    setCurrent(place) {
      state.current = cleanPlace(place);
      if (place.gps) state.here = state.current;
      return save();
    },
    forgetHere() { state.here = null; return save(); },
    setRadar(source) { state.radar = source; return save(); },
    has: (place) => indexOf(place) >= 0,
    /** Merken; ein eigener Standort wird dabei zu einem festen Ort. */
    add(place, at = state.places.length) {
      if (indexOf(place) < 0) state.places.splice(at, 0, cleanPlace({ ...place, gps: false }));
      return save();
    },
    /** Vergessen. Gibt die alte Stelle zurück, damit „Rückgängig“ den Ort wieder dorthin setzt. */
    remove(place) {
      const i = indexOf(place);
      if (i >= 0) state.places.splice(i, 1);
      save();
      return i;
    },

    /** Letzte Antworten eines Ortes: { forecast, alerts, air } mit je { raw, at } */
    cached: (place) => read(storage, CACHE)?.[keyOf(place)] ?? {},
    remember(place, part, value, at) {
      const cache = read(storage, CACHE) ?? {};
      const key = keyOf(place);
      cache[key] = { ...cache[key], [part]: { raw: value, at }, at };
      const keep = Object.entries(cache).sort(([, a], [, b]) => b.at - a.at).slice(0, CACHED_PLACES);
      // Speicher voll? Dann wenigstens den aktuellen Ort behalten.
      return write(storage, CACHE, Object.fromEntries(keep)) || write(storage, CACHE, Object.fromEntries(keep.slice(0, 1)));
    },
  };
}
