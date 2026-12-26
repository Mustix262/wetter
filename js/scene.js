/*
 * Die Landschaft oben in der App. Sie ist kein Symbolbild, sondern zeichnet das Wetter nach:
 *   Sonne und Mond stehen dort, wo sie am Himmel stehen (Blick zur Mittagssonne), der Mond mit seiner Phase
 *   Wolken nach Bedeckung, dazu Regen, Schnee, Nebel und Gewitter
 *   der Windsack zeigt Richtung und Stärke, ab 28 km/h steht er waagerecht
 *   Fenster leuchten abends und morgens, Schornsteine rauchen bei Kälte, Schnee liegt nur, wenn er wirklich liegt
 *
 * drawScene() liefert reinen SVG-Text und braucht keinen Browser. Fallende Tropfen und Flocken: js/fall.js
 */
import { moonPhase, moonPosition, sunPosition } from './astro.js';
import { colours, smooth } from './palette.js';

const n = (v) => (Math.round(v * 10) / 10).toString();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- Was für ein Wetter? ---------- */

const RAINY = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99];
const SNOWY = [71, 73, 75, 77, 85, 86];

/** Aus den Messwerten ableiten, was gezeichnet wird. */
export function sceneMood({ time, lat, lon, code, cloud = 0, rain = 0, snowDepth = 0, wind = 0, windFrom = 270, temp = 10, hour }) {
  const sun = sunPosition(time, lat, lon);
  const clock = hour ?? (((time / 3600000 + lon / 15) % 24) + 24) % 24; // Ortszeit, notfalls aus dem Längengrad
  const storm = code >= 95;
  const falling = SNOWY.includes(code) ? 'snow' : RAINY.includes(code) ? 'rain' : null;
  const fog = code === 45 || code === 48;
  // Schauer kommen auch bei Sonne vor, Dauerregen nicht
  const showers = [80, 81, 85].includes(code);
  const dull = fog || storm || (falling && !showers) ? 1 : smooth(0.6, 0.97, cloud) * (showers ? 0.75 : 1);
  return {
    time, lat, lon, code, cloud, temp, storm, falling, fog, dull, sun, clock,
    moon: { ...moonPosition(time, lat, lon), ...moonPhase(time) },
    deck: storm ? 'storm' : fog ? 'fog' : falling ?? 'day',
    amount: rain,
    snowy: snowDepth >= 0.01,
    wind,
    // Blick nach Süden (auf der Südhalbkugel nach Norden): Westwind kommt von rechts
    windX: Math.sin((windFrom * Math.PI) / 180) * (lat < 0 ? -1 : 1),
  };
}

/* ---------- Himmel ---------- */

/** Platz von Sonne oder Mond: morgens weiter links, abends weiter rechts, immer neben der Schrift. */
function skyPlace({ azimuth, altitude }, { width, horizon, top, lat }) {
  const side = lat < 0 ? (((azimuth + 180) % 360) - 180) * -1 : azimuth - 180;
  return {
    x: width * 0.8 + clamp(side / 130, -1, 1) * width * (width < 700 ? 0.09 : 0.15),
    y: horizon - Math.sin((clamp(altitude, -12, 90) * Math.PI) / 180) * (horizon - top) * 1.05,
  };
}

function stars(width, horizon) {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let out = '';
  for (let i = 0; i < Math.round(width / 11); i++) {
    out += `<circle cx="${n(random() * width)}" cy="${n(random() ** 1.3 * horizon * 0.95)}" r="${n(0.6 + random() * 0.9)}"/>`;
  }
  return out;
}

/** Beleuchteter Teil des Mondes als Fläche: ein Halbkreis und ein Ellipsenbogen. */
function moonShape(x, y, r, phase, lat) {
  const waxing = phase < 0.5;
  const bulge = Math.cos(phase * 2 * Math.PI); // 1 = Neumond, −1 = Vollmond
  const right = waxing === lat >= 0; // auf der Südhalbkugel spiegelverkehrt
  const outer = right ? 1 : 0;
  const inner = bulge > 0 ? 1 - outer : outer;
  return `M${n(x)} ${n(y - r)}A${r} ${r} 0 0 ${outer} ${n(x)} ${n(y + r)}A${n(Math.max(0.1, Math.abs(bulge) * r))} ${r} 0 0 ${inner} ${n(x)} ${n(y - r)}Z`;
}

const CLOUDS = [ // Breite 100, Unterkante bei y = 0
  'M12 0C3 0 -3 -7 0 -15C2 -22 9 -25 16 -23C18 -36 32 -43 44 -37C52 -48 72 -46 77 -32C88 -34 99 -27 98 -14C98 -5 91 0 83 0Z',
  'M10 0C2 0 -2 -7 1 -13C4 -19 10 -21 16 -19C22 -30 38 -33 47 -25C56 -32 71 -29 75 -18C86 -20 97 -14 96 -6C95 -2 91 0 86 0Z',
];

/** Einzelne Haufenwolken, nur rechts und tief genug, damit die Schrift frei bleibt. */
function looseClouds(mood, c, { width, horizon, top }) {
  const count = mood.cloud < 0.12 ? 0 : mood.cloud < 0.3 ? 1 : mood.cloud < 0.5 ? 2 : mood.cloud < 0.7 ? 3 : 4;
  const span = horizon - top;
  const spots = [[0.82, 0.52, 1.1, 0], [0.7, 0.93, 0.8, 1], [0.96, 0.24, 0.9, 1], [0.72, 0.17, 0.85, 0]];
  return spots.slice(0, count).map(([fx, fy, size, kind]) => {
    const x = width * fx - 50 * size;
    const y = top + span * fy;
    return `<path transform="translate(${n(x + 7)} ${n(y + 6)}) scale(${size})" d="${CLOUDS[kind]}" fill="${c.cloudShade}"/>`
      + `<path transform="translate(${n(x)} ${n(y)}) scale(${size})" d="${CLOUDS[kind]}" fill="${c.cloud}"/>`;
  }).join('');
}

/** Geschlossene Decke: Lagen aus Papier, links tiefer als rechts – dort bleibt der Horizont hell. */
function deckLayers(c, { width, horizon, top, bottom }) {
  const steps = [1.5, 0.75, 1.1, 0.6, 1.7, 0.9, 0.7, 1.3];
  const edge = (left, right, size, shift) => {
    let d = `M-60 -20H${n(width + 60)}V${n(right)}`;
    for (let x = width + 60, i = shift; x > -60; i++) {
      const w = size * steps[i % steps.length];
      x -= w;
      const y = lerp(right, left, (width + 60 - x) / (width + 120)) + (i % 3 - 1) * 5;
      d += `A${n(w * 0.56)} ${n(w * 0.4)} 0 0 1 ${n(x)} ${n(y)}`;
    }
    return `${d}V-20Z`;
  };
  const span = horizon - top;
  return `<rect width="${width}" height="${n(bottom)}" fill="${c.layers[3]}"/>`
    + `<path d="${edge(horizon + 30, top + span * 0.66, 84, 2)}" fill="${c.layers[2]}"/>`
    + `<path d="${edge(top + span * 0.7, top + span * 0.3, 104, 4)}" fill="${c.layers[1]}"/>`
    + `<path d="${edge(top + span * 0.28, top - 12, 90, 0)}" fill="${c.layers[0]}"/>`;
}

function sky(mood, c, box) {
  const { width, height, horizon, top } = box;
  const sun = skyPlace(mood.sun, { width, horizon, top, lat: mood.lat });
  const moon = skyPlace(mood.moon, { width, horizon, top, lat: mood.lat });
  const night = mood.sun.altitude < -5;
  const moonUp = mood.moon.altitude > 2 && mood.moon.fraction > 0.04;
  const centre = night ? (moonUp ? moon : { x: width * 0.75, y: horizon + 160 }) : sun;
  const reach = Math.min(1.35, 0.8 + width / 1900);
  let out = `<rect width="${width}" height="${height}" fill="${c.sky[0]}"/>`;
  out += [168, 108, 52].map((r, i) => `<circle cx="${n(centre.x)}" cy="${n(centre.y)}" r="${n(r * reach)}" fill="${c.sky[i + 1]}"/>`).join('');
  if (mood.sun.altitude < -4 && mood.dull < 0.8) {
    out += `<g fill="#fff" opacity="${n(smooth(-4, -12, mood.sun.altitude) * 0.8 * (1 - mood.dull))}">${stars(width, horizon)}</g>`;
  }
  if (mood.sun.altitude > -3) {
    out += `<circle cx="${n(sun.x)}" cy="${n(sun.y)}" r="27" fill="${mood.sun.altitude < 6 ? '#ffb43a' : '#ffcb3d'}"/>`;
  }
  if (moonUp && mood.sun.altitude < 0) {
    out += `<circle cx="${n(moon.x)}" cy="${n(moon.y)}" r="21" fill="${c.sky[3]}"/><path d="${moonShape(moon.x, moon.y, 21, mood.moon.phase, mood.lat)}" fill="#f6ecc9"/>`;
  }
  if (mood.dull > 0.02) out += `<g opacity="${n(smooth(0, 0.7, mood.dull) * 10) / 10}">${deckLayers(c, { ...box, bottom: height })}</g>`;
  if (mood.dull < 0.75) out += looseClouds(mood, c, box);
  return out;
}

/* ---------- Dorf ---------- */

/** Haus mit Giebel zum Betrachter. x, y = linke untere Ecke. */
function house(x, y, w, h, c, { beams = false, windows = [], roof = c.roof, peak = 0.62, snowy = false } = {}) {
  const top = y - h;
  const ridge = top - w * peak;
  let out = `<path d="M${n(x)} ${y}V${n(top)}L${n(x + w / 2)} ${n(ridge + 3)}L${n(x + w)} ${n(top)}V${y}Z" fill="${c.wall}"/>`;
  if (beams) {
    out += `<path d="M${n(x + 1)} ${n(top)}H${n(x + w - 1)}M${n(x + 1)} ${n(top + h * 0.5)}H${n(x + w - 1)}M${n(x + w / 2)} ${n(ridge + 6)}V${y}M${n(x + 1.2)} ${n(top)}V${y}M${n(x + w - 1.2)} ${n(top)}V${y}`
      + `M${n(x + 1)} ${n(top + h * 0.5)}L${n(x + w * 0.27)} ${n(top)}M${n(x + w - 1)} ${n(top + h * 0.5)}L${n(x + w * 0.73)} ${n(top)}M${n(x + w * 0.27)} ${n(top)}L${n(x + w / 2)} ${n(top - w * 0.3)}L${n(x + w * 0.73)} ${n(top)}" stroke="${c.beam}" stroke-width="1.7" fill="none"/>`;
  }
  out += `<path d="M${n(x - 3)} ${n(top + 2.5)}L${n(x + w / 2)} ${n(ridge)}L${n(x + w + 3)} ${n(top + 2.5)}" stroke="${snowy ? c.snow : roof}" stroke-width="4.6" stroke-linejoin="round" stroke-linecap="round" fill="none"/>`;
  return out + windows.map(([fx, fy, lit]) => `<rect x="${n(x + w * fx - 2.4)}" y="${n(top + h * fy)}" width="4.8" height="6" fill="${lit}"/>`).join('');
}

/** Haus mit Dachfläche zum Betrachter, optional mit rauchendem Schornstein. */
function barn(x, y, w, h, c, { windows = [], snowy = false, roofH = 13 } = {}) {
  const top = y - h;
  return `<rect x="${n(x)}" y="${n(top)}" width="${w}" height="${h}" fill="${c.shade}"/>`
    + `<path d="M${n(x - 3)} ${n(top + 1)}L${n(x + 5)} ${n(top - roofH)}H${n(x + w - 5)}L${n(x + w + 3)} ${n(top + 1)}Z" fill="${snowy ? c.snow : c.roof}"/>`
    + windows.map(([fx, lit]) => `<rect x="${n(x + w * fx - 2.4)}" y="${n(top + h * 0.32)}" width="4.8" height="6" fill="${lit}"/>`).join('');
}

function church(x, y, c, lit, snowy) {
  const t = y - 62;
  return `<rect x="${x + 15}" y="${y - 27}" width="42" height="27" fill="${c.shade}"/>`
    + `<path d="M${x + 14} ${y - 26}L${x + 20} ${y - 45}H${x + 54}L${x + 60} ${y - 26}Z" fill="${snowy ? c.snow : c.roof}"/>`
    + [27, 38, 49].map((dx) => `<path d="M${x + dx - 2.5} ${y - 6}V${y - 16}a2.5 2.5 0 0 1 5 0V${y - 6}Z" fill="${lit}"/>`).join('')
    + `<rect x="${x}" y="${t}" width="19" height="62" fill="${c.wall}"/>`
    // Zwiebelhaube: gedrungen, mit kleiner Laterne und Wetterhahn
    + `<path d="M${x - 2} ${t}H${x + 21}C${x + 21} ${t - 4} ${x + 25} ${t - 7} ${x + 22} ${t - 13}C${x + 19} ${t - 19} ${x + 13} ${t - 18} ${x + 12} ${t - 25}H${x + 7}C${x + 6} ${t - 18} ${x} ${t - 19} ${x - 3} ${t - 13}C${x - 6} ${t - 7} ${x - 2} ${t - 4} ${x - 2} ${t}Z" fill="${c.slate}"/>`
    + `<path d="M${x + 9.5} ${t - 24}V${t - 39}" stroke="${c.slate}" stroke-width="1.6"/>`
    + `<path d="M${x + 4} ${t - 40}c2 3 4 3.5 6 2.5c1-.5 1.5-2 1.5-3.5l3 1.2l-1.5 1.2c0 4-2.5 5.6-5 5.6c-2.5 0-4.5-2.5-4-7Z" fill="${c.slate}"/>`
    + `<circle cx="${x + 9.5}" cy="${t + 12}" r="4.6" fill="${c.beam}" opacity=".85"/><path d="M${x + 9.5} ${t + 9.2}V${t + 12}l2 1.5" stroke="${c.wall}" stroke-width="1.1" fill="none"/>`
    + `<path d="M${x + 7} ${t + 34}v-8a2.5 2.5 0 0 1 5 0v8Z" fill="${lit}"/>`;
}

const fir = (x, y, h, fill, cap) => {
  const w = h * 0.36;
  const tier = (from, to, half) => `M${n(x)} ${n(y - from)}L${n(x + half)} ${n(y - to)}H${n(x - half)}Z`;
  return `<path d="${tier(h, h * 0.56, w * 0.62)}${tier(h * 0.8, h * 0.3, w * 0.84)}${tier(h * 0.56, 0, w)}" fill="${fill}"/>`
    + (cap ? `<path d="${tier(h, h * 0.8, w * 0.29)}" fill="${cap}"/>` : '');
};
const tree = (x, y, r, fill, trunk) => `<path d="M${n(x)} ${n(y)}V${n(y - r * 1.4)}" stroke="${trunk}" stroke-width="${n(r * 0.22)}"/>`
  + `<circle cx="${n(x)}" cy="${n(y - r * 1.9)}" r="${n(r)}" fill="${fill}"/>`;

/** Rauch steigt bei Kälte auf und wird vom Wind weggetragen. */
function smoke(x, y, mood, c) {
  if (mood.temp > 8) return '';
  const push = mood.windX * clamp(mood.wind, 0, 40) * 0.5;
  return `<g class="smoke" fill="${c.cloudShade}" opacity=".7">${[0, 1, 2, 3].map((i) => `<circle cx="${n(x + push * (i + 0.4) * 0.8)}" cy="${n(y - 5 - i * (8.5 - Math.min(5, mood.wind / 8)))}" r="${n(2.2 + i * 1.3)}"/>`).join('')}</g>`;
}

/* ---------- Windsack ---------- */

/** Fünf Stoffringe. Jeder braucht etwa 5,6 km/h (3 Knoten), um sich aufzurichten – wie am echten Windsack. */
export function sockAngles(wind) {
  return [0, 1, 2, 3, 4].map((i) => lerp(82, 4, smooth(i * 5.6 - 1, (i + 1) * 5.6 + 1, wind)));
}

function windsock(x, y, mood, c) {
  const pole = 62;
  const dir = mood.windX >= 0 ? 1 : -1;
  const reach = Math.max(0.45, Math.abs(mood.windX)); // Wind von vorne oder hinten: verkürzt
  const dim = (hex) => (c.day > 0.5 ? hex : hex === '#e2452f' ? '#7d3440' : '#8693ad');
  let [px, py] = [x, y - pole + 4];
  let half = 6.4;
  let cloth = '';
  sockAngles(mood.wind).forEach((angle, i) => {
    const rad = (angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(rad) * 8.6 * dir * reach, Math.sin(rad) * 8.6];
    const next = half - 0.85;
    const [nx, ny] = [-Math.sin(rad) * dir, Math.cos(rad)];
    cloth += `<path d="M${n(px - nx * half)} ${n(py - ny * half)}L${n(px + dx - nx * next)} ${n(py + dy - ny * next)}L${n(px + dx + nx * next)} ${n(py + dy + ny * next)}L${n(px + nx * half)} ${n(py + ny * half)}Z" fill="${dim(i % 2 ? '#f5f0e6' : '#e2452f')}"/>`;
    [px, py, half] = [px + dx, py + dy, next];
  });
  return `<g class="sock"><path d="M${x} ${y + 6}V${y - pole - 4}" stroke="${mood.snowy || c.day < 0.5 ? c.slate : '#e9e2d3'}" stroke-width="2.6" stroke-linecap="round"/><g class="cloth ${dir > 0 ? 'right' : 'left'}">${cloth}</g></g>`;
}

/* ---------- Landschaft: 1600 breit, 300 hoch, unten Mitte verankert ---------- */

function land(mood, c) {
  const [far, middle, front] = c.land;
  // Licht an, sobald es dunkel ist; nachts brennt es nur noch in zwei Fenstern. An trüben Tagen auch tagsüber.
  const dark = mood.sun.altitude < 1;
  const awake = mood.clock >= 5.5 && mood.clock < 23;
  const gloomy = mood.dull > 0.9 && mood.sun.altitude < 14;
  const pane = (dark && awake) || gloomy ? '#ffd36b' : c.slate;
  const late = dark ? '#ffd36b' : pane;
  const cap = mood.snowy ? c.snow : null;
  const opts = { snowy: mood.snowy };
  const veil = (d, opacity) => (mood.fog ? `<path d="${d}" fill="${c.layers[3]}" opacity="${opacity}"/>` : '');
  return `<path d="M0 150C110 134 220 132 340 150S560 178 690 172S850 116 950 118S1100 172 1240 146S1480 112 1600 150V300H0Z" fill="${far}"/>`
    // Burg auf dem hinteren Hügel
    + `<path d="M930 124V106h4v-5h4v5h4v-5h4v5h4v8h13v-6h5v6h4v-22l6-9l6 9v38Z" fill="${far}"/><path d="M978 94v5M938 111v4" stroke="${dark && awake ? '#ffd36b' : far}" stroke-width="2.2"/>`
    + veil('M-60 180C140 158 300 182 520 184S860 152 1060 166S1420 176 1660 158V260H-60Z', 0.72)
    + `<path d="M0 226C150 190 300 186 430 208S690 236 800 212S1040 176 1190 208S1450 232 1600 204V300H0Z" fill="${middle}"/>`
    + fir(560, 224, 40, front, cap) + fir(541, 224, 30, front, cap) + fir(640, 230, 32, front, cap) + fir(657, 229, 44, front, cap) + fir(675, 230, 29, front, cap)
    + tree(470, 220, 12, c.leaves, c.beam) + tree(704, 228, 11, c.leaves, c.beam)
    + smoke(744, 192, mood, c) + `<rect x="741" y="193" width="6" height="12" fill="${c.beam}"/>`
    + barn(724, 223, 38, 17, c, { ...opts, windows: [[0.28, pane], [0.72, late]] })
    + house(766, 220, 30, 27, c, { ...opts, beams: true, windows: [[0.28, 0.18, pane], [0.72, 0.18, pane], [0.72, 0.64, pane]] })
    + house(806, 215, 26, 22, c, { ...opts, windows: [[0.3, 0.25, pane], [0.7, 0.25, late]] })
    + tree(843, 211, 9, c.leaves, c.beam)
    + church(858, 208, c, pane, mood.snowy)
    + smoke(937, 170, mood, c) + `<rect x="934" y="171" width="6" height="12" fill="${c.beam}"/>`
    + barn(922, 201, 34, 16, c, { ...opts, windows: [[0.3, pane], [0.7, pane]] })
    + tree(970, 200, 10, c.leaves, c.beam) + fir(1040, 200, 36, front, cap) + fir(1058, 201, 28, front, cap) + tree(1130, 208, 11, c.leaves, c.beam)
    + veil('M-60 238C120 222 330 244 560 230S880 214 1080 228S1430 246 1660 224V262H-60Z', 0.6)
    + windsock(700, 264, mood, c)
    + `<path d="M0 268C160 240 330 246 480 262S740 276 860 256S1090 236 1240 258S1470 276 1600 252V301H0Z" fill="${front}"/>`
    + [[612, 268, 40], [630, 272, 30], [962, 252, 34], [980, 252, 48], [1000, 254, 32], [1180, 258, 44], [420, 262, 42], [440, 266, 30], [300, 258, 38], [1330, 268, 40]].map(([x, y, h]) => fir(x, y, h, front, null)).join('');
}

const bolt = (x, y) => `<path class="bolt" d="M${n(x)} ${n(y)}l-17 40h13l-9 36l31-47h-14l12-29Z" fill="#ffd23f"/>`;

/** Auf dem Handy wächst die Landschaft mit der Breite, auf großen Bildschirmen sieht man stattdessen mehr davon. */
export const landScale = (width) => (width < 480 ? width / 390 : Math.max(1.25, width / 1600));

/**
 * Ganze Zeichnung als SVG-Inhalt. width/height in Pixeln, top = freier Rand oben (Statusleiste).
 * Rückgabe: { svg, colours, mood }
 */
export function drawScene(weather, { width, height, top = 0 }) {
  const mood = sceneMood(weather);
  const c = colours({ altitude: mood.sun.altitude, morning: mood.sun.azimuth < 180, dull: mood.dull, deck: mood.deck, snowy: mood.snowy, time: mood.time, lat: mood.lat });
  const scale = landScale(width);
  const box = { width, height, horizon: height - 152 * scale, top: top + 62 };
  const left = width / 2 - 800 * scale;
  const svg = sky(mood, c, box)
    + (mood.storm ? bolt(width * 0.72, box.horizon - (box.horizon - box.top) * 0.62) : '')
    + `<g transform="translate(${n(left)} ${n(height - 300 * scale)}) scale(${scale.toFixed(3)})">${land(mood, c)}</g>`;
  return { svg, colours: c, mood };
}
