/*
 * Radarbilder des Deutschen Wetterdienstes (Komposit RV, über Bright Sky) lesen und für die Karte umrechnen.
 *
 * Das Raster ist 1 km fein, in Werten von 0,01 mm je 5 Minuten, und in polarstereografischer Projektion:
 * Auf einer normalen Karte läge es schief. warpMap() rechnet deshalb für jeden Bildpunkt aus, woher sein Wert kommt.
 * Diese Datei braucht keinen Browser und wird in test/radar-data.test.js gegen die Eckpunkte des DWD geprüft.
 */

const { PI, sin, cos, tan, sqrt, atan, exp, log } = Math;
const RAD = PI / 180;

/* ---------- Projektion: +proj=stere +lat_0=90 +lat_ts=60 +lon_0=10, Ellipsoid WGS 84 ---------- */

const A = 6378137;
const E = sqrt(1 - (6356752.3142451802 / A) ** 2);
const shrink = (phi) => tan(PI / 4 - phi / 2) / ((1 - E * sin(phi)) / (1 + E * sin(phi))) ** (E / 2);
const TRUE_LAT = 60 * RAD;
const SCALE = (A * cos(TRUE_LAT)) / sqrt(1 - (E * sin(TRUE_LAT)) ** 2) / shrink(TRUE_LAT);

/** Lage im ganzen Raster: Spalte 0–1099 von links, Zeile 0–1199 von oben. Ganze Zahlen sind Pixelmitten. */
export function toGrid(lat, lon) {
  const r = SCALE * shrink(lat * RAD);
  const angle = (lon - 10) * RAD;
  return { col: (r * sin(angle) + 543196.83521776402) / 1000, row: (r * cos(angle) - 3622588.8619310018) / 1000 };
}

/* ---------- Bilder lesen ---------- */

async function unpack(text) {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint16Array(await new Response(stream).arrayBuffer());
}
export const canUnpack = () => typeof DecompressionStream === 'function';

/**
 * Störpunkte entfernen: Windräder und Vögel erscheinen als einzelne, oft sehr helle Pixel.
 * Echter Regen hat Nachbarn und springt nicht von einem Kilometer zum nächsten auf das Vielfache.
 */
export function despeckle(values, width, height) {
  const out = new Uint16Array(values);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = values[y * width + x];
      if (!v) continue;
      let wet = 0;
      let most = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(width - 1, x + 1); i++) {
          const near = i === x && j === y ? 0 : values[j * width + i];
          if (near) wet++;
          if (near > most) most = near;
        }
      }
      if (wet < 2) out[y * width + x] = 0;
      else if (v > most * 6) out[y * width + x] = most;
    }
  }
  return out;
}

/** Antwort von Bright Sky → { left, top, width, height, frames: [{ time, forecast, values }] }, nach Zeit sortiert */
export async function readRadar(raw) {
  if (!raw?.radar?.length || !raw.bbox) throw new Error('Radar unvollständig');
  const [top, left, bottom, right] = raw.bbox;
  const [width, height] = [right - left + 1, bottom - top + 1];
  const frames = await Promise.all(raw.radar.map(async (f) => {
    const values = typeof f.precipitation_5 === 'string' ? await unpack(f.precipitation_5) : Uint16Array.from(f.precipitation_5.flat());
    if (values.length !== width * height) throw new Error('Radarbild hat die falsche Größe');
    const time = Date.parse(f.timestamp);
    // Quelle „…::2026-12-26T12:50“ = Zeitpunkt der letzten Messung. Alles danach ist Vorhersage.
    const measured = Date.parse(String(f.source).split('::').at(-1));
    return { time, forecast: time > measured, values: despeckle(values, width, height) };
  }));
  return { left, top, width, height, frames: frames.sort((a, b) => a.time - b.time) };
}

const perHour = (value) => value * 0.12; // 0,01 mm in 5 Minuten → mm pro Stunde

/** Regen am Ort: Mittel aus 3 × 3 km je Bild, als Schritte für nowcast() */
export function rainAt(radar, { lat, lon }) {
  const { col, row } = toGrid(lat, lon);
  const [x0, y0] = [Math.round(col) - radar.left, Math.round(row) - radar.top];
  if (x0 < 1 || y0 < 1 || x0 > radar.width - 2 || y0 > radar.height - 2) return [];
  return radar.frames.map((f) => {
    let sum = 0;
    for (let y = y0 - 1; y <= y0 + 1; y++) for (let x = x0 - 1; x <= x0 + 1; x++) sum += f.values[y * radar.width + x];
    return { from: f.time - 300000, to: f.time, rate: perHour(sum / 9) };
  });
}

/* ---------- Umrechnung auf die Karte ---------- */

/** Stufen in mm pro Stunde: leicht, leicht bis mäßig, mäßig, stark, sehr stark */
export const STEPS = [0.2, 1, 2.5, 10, 25];

const mercatorY = (lat) => log(tan(PI / 4 + (lat * RAD) / 2));
const inverseY = (y) => (2 * atan(exp(y)) - PI / 2) / RAD;

/** Kartenausschnitt um den Ort: [[Süd, West], [Nord, Ost]] */
export function boundsAround({ lat, lon }, metres) {
  const dLat = metres / 111320;
  const dLon = metres / (111320 * cos(lat * RAD));
  return [[lat - dLat, lon - dLon], [lat + dLat, lon + dLon]];
}

/**
 * Einmal je Ort berechnen: für jeden der size × size Bildpunkte die Lage im Radarbild und die Deckkraft.
 * Zum Rand hin wird das Bild kreisförmig durchsichtig, damit kein harter Kasten auf der Karte liegt.
 */
export function warpMap(radar, bounds, size) {
  const [[south, west], [north, east]] = bounds;
  const [yTop, yBottom] = [mercatorY(north), mercatorY(south)];
  const cols = new Float32Array(size * size);
  const rows = new Float32Array(size * size);
  const alpha = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    const lat = inverseY(yTop + ((yBottom - yTop) * (j + 0.5)) / size);
    const r = SCALE * shrink(lat * RAD); // je Zeile gleich, spart den größten Teil der Rechnung
    for (let i = 0; i < size; i++) {
      const angle = (west + ((east - west) * (i + 0.5)) / size - 10) * RAD;
      const col = (r * sin(angle) + 543196.83521776402) / 1000 - radar.left;
      const row = (r * cos(angle) - 3622588.8619310018) / 1000 - radar.top;
      const k = j * size + i;
      const fade = (1 - Math.hypot((i + 0.5) / size - 0.5, (j + 0.5) / size - 0.5) * 2) / 0.1;
      if (fade <= 0 || col < 0 || row < 0 || col >= radar.width - 1 || row >= radar.height - 1) continue;
      cols[k] = col;
      rows[k] = row;
      alpha[k] = Math.min(1, fade) * 255;
    }
  }
  return { size, cols, rows, alpha };
}

/** Ein Radarbild in Farbstufen. colours: fünf [r, g, b]. pixels: Uint8ClampedArray (RGBA) der Größe size × size */
export function paint(radar, frame, map, colours, pixels) {
  const { cols, rows, alpha } = map;
  const { width } = radar;
  const v = frame.values;
  const limits = STEPS.map((mm) => mm / 0.12);
  for (let k = 0, p = 0; k < alpha.length; k++, p += 4) {
    pixels[p + 3] = 0;
    if (!alpha[k]) continue;
    const x = cols[k] | 0;
    const y = rows[k] | 0;
    const i = y * width + x;
    const [a, b, c, d] = [v[i], v[i + 1], v[i + width], v[i + width + 1]];
    if (!(a | b | c | d)) continue;
    const fx = cols[k] - x;
    const fy = rows[k] - y;
    const value = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    if (value < limits[0]) continue;
    let step = 4;
    while (value < limits[step]) step--;
    const colour = colours[step];
    pixels[p] = colour[0];
    pixels[p + 1] = colour[1];
    pixels[p + 2] = colour[2];
    pixels[p + 3] = alpha[k];
  }
}
