/*
 * Farben von Himmel und Landschaft. Sie werden aus Sonnenhöhe, Bewölkung, Jahreszeit und Schnee berechnet,
 * damit der Übergang von Nacht über Morgenrot zu Tag fließend ist.
 *
 * Auf dem Himmel steht weiße Schrift. test/palette.test.js prüft deshalb für alle Lagen den Kontrast.
 */

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const smooth = (from, to, v) => { const t = clamp((v - from) / (to - from)); return t * t * (3 - 2 * t); };

/* ---------- Farben mischen (OKLab: gleichmäßig fürs Auge, kein Grauschleier in der Mitte) ---------- */

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const channels = (hex) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));

function toLab(hex) {
  const [r, g, b] = channels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return `#${[
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.round(clamp(toGamma(Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Farbe zwischen a (t = 0) und b (t = 1). */
export function mix(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const from = toLab(a);
  const to = toLab(b);
  return toHex(from.map((v, i) => v + (to[i] - v) * t));
}
const mixAll = (a, b, t) => a.map((c, i) => mix(c, b[i], t));

/* ---------- Farbtafeln ---------- */

// Himmel: von außen nach innen. Der erste Wert füllt den Himmel, die übrigen sind die Ringe um Sonne oder Mond.
const SKY = {
  day: ['#115a97', '#1865a4', '#2272b1', '#4a96ce'],
  dusk: ['#33285a', '#6b2d5c', '#a23a46', '#e06d2e'],
  dawn: ['#2a3565', '#5a4173', '#9e4a5b', '#db7538'],
  night: ['#0a1630', '#0e1d3c', '#14264c', '#1f3462'],
};
// Wolkendecke: drei Lagen Papier von oben nach unten, zuletzt der helle Streifen am Horizont
const DECK = {
  day: ['#46586a', '#516476', '#5c7082', '#8b9dab'],
  rain: ['#384858', '#435464', '#4f6171', '#74879a'],
  storm: ['#2b2e42', '#373a50', '#44475e', '#746b7c'],
  snow: ['#4c6176', '#566c82', '#5f768b', '#9db1c1'],
  fog: ['#56646e', '#5f6d77', '#687680', '#a0adb5'],
  night: ['#121924', '#182130', '#1f2a3a', '#2b3850'],
};
const LAND = { // hinten, Mitte, vorne
  day: ['#3f7e90', '#4d9457', '#1d4a39'],
  dusk: ['#5a3358', '#4a2c4f', '#241a35'],
  night: ['#17294c', '#132340', '#0a1428'],
  grey: ['#5f7680', '#587a62', '#25433b'],
  snow: ['#b4c8d6', '#e3ecf2', '#2a4a59'],
};
const MEADOW = { spring: '#68a64c', summer: '#4d9457', autumn: '#9a8a45', winter: '#74875a' };
const LEAVES = { spring: '#83bd55', summer: '#35784a', autumn: '#c9782f', winter: '#7b6a5b' };
const TOWN = {
  day: { wall: '#f4e9d6', shade: '#dccdb4', roof: '#b0452f', slate: '#3d5363', beam: '#5b3a2c' },
  night: { wall: '#36456a', shade: '#2b395b', roof: '#212d4b', slate: '#1a2540', beam: '#1c2740' },
};

export function season(ms, lat) {
  if (Math.abs(lat) < 20) return 'summer'; // in den Tropen gibt es unsere Jahreszeiten nicht
  const month = (new Date(ms).getUTCMonth() + (lat < 0 ? 6 : 0)) % 12;
  return month < 2 || month > 10 ? 'winter' : month < 5 ? 'spring' : month < 8 ? 'summer' : 'autumn';
}

/**
 * Alle Farben der Zeichnung.
 * altitude: Sonnenhöhe in Grad · morning: vor dem Mittag · dull: 0 = freier Himmel, 1 = geschlossene Wolkendecke
 * deck: 'day' | 'rain' | 'storm' | 'snow' | 'fog' · snowy: Schnee liegt am Boden
 */
export function colours({ altitude, morning, dull, deck = 'day', snowy = false, time, lat }) {
  const day = smooth(-7, 7, altitude);
  const glow = clamp(1 - Math.abs(altitude - 0.5) / 8.5) * (1 - 0.92 * dull); // Morgen- und Abendrot
  const clear = mixAll(mixAll(SKY.night, SKY.day, day), morning ? SKY.dawn : SKY.dusk, glow);
  const layers = mixAll(DECK.night, DECK[deck], day);
  const meadow = [LAND.day[0], MEADOW[season(time, lat)], LAND.day[2]];
  const lit = snowy ? LAND.snow : mixAll(meadow, LAND.grey, dull * 0.8);
  const dark = snowy ? mixAll(LAND.night, LAND.snow, 0.28) : LAND.night;
  const land = mixAll(mixAll(dark, lit, day), LAND.dusk, glow * (snowy ? 0.45 : 0.92));
  land[2] = mix(mix(LAND.night[2], mix(LAND.day[2], LAND.grey[2], dull), day), LAND.dusk[2], glow * 0.8); // vorne steht Schrift
  const town = Object.fromEntries(Object.keys(TOWN.day).map((k) => [k, mix(TOWN.night[k], mix(TOWN.day[k], '#8a959c', dull * 0.22), day)]));
  return {
    sky: mixAll(clear, [layers[0], layers[1], layers[2], layers[2]], dull),
    layers,
    land,
    ...town,
    leaves: mix(mix('#101c33', LEAVES[season(time, lat)], day), LAND.dusk[1], glow * 0.6),
    snow: mix('#7f93b4', '#ffffff', day),
    cloud: mix(mix('#33435f', '#f3f7fa', day), '#f2c4ae', glow * 0.75),
    cloudShade: mix(mix('#26344e', '#cfdce6', day), '#b87482', glow * 0.75),
    day,
    glow,
  };
}
