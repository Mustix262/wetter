/*
 * Sonne und Mond: Wo stehen sie gerade am Himmel, und wie voll ist der Mond?
 * Näherungsformeln: Sonne auf 0,3° genau, Mond auf etwa 3°. Das reicht für die Zeichnung und kommt ohne Internet aus.
 *
 * Alle Winkel in Grad. azimuth: 0 = Norden, 90 = Osten, 180 = Süden, 270 = Westen.
 * altitude: Höhe über dem Horizont, negativ = untergegangen.
 */

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const OBLIQUITY = 23.4397 * RAD; // Neigung der Erdachse
const SUN_KM = 149598000;

const { sin, cos, tan, asin, acos, atan2, PI } = Math;
const daysSince2000 = (ms) => ms / DAY_MS - 10957.5;

/** Ekliptische Länge und Breite in Rektaszension und Deklination umrechnen. */
function equatorial(lon, lat) {
  return {
    ra: atan2(sin(lon) * cos(OBLIQUITY) - tan(lat) * sin(OBLIQUITY), cos(lon)),
    dec: asin(sin(lat) * cos(OBLIQUITY) + cos(lat) * sin(OBLIQUITY) * sin(lon)),
  };
}

function sunCoords(d) {
  const anomaly = RAD * (357.5291 + 0.98560028 * d);
  const centre = RAD * (1.9148 * sin(anomaly) + 0.02 * sin(2 * anomaly) + 0.0003 * sin(3 * anomaly));
  return equatorial(anomaly + centre + RAD * 102.9372 + PI, 0);
}

function moonCoords(d) {
  const mean = RAD * (218.316 + 13.176396 * d);
  const anomaly = RAD * (134.963 + 13.064993 * d);
  const node = RAD * (93.272 + 13.22935 * d);
  return {
    ...equatorial(mean + RAD * 6.289 * sin(anomaly), RAD * 5.128 * sin(node)),
    km: 385001 - 20905 * cos(anomaly),
  };
}

function horizontal({ ra, dec }, d, lat, lon) {
  const hour = RAD * (280.16 + 360.9856235 * d) + RAD * lon - ra;
  const phi = RAD * lat;
  const azimuth = atan2(sin(hour), cos(hour) * sin(phi) - tan(dec) * cos(phi)) / RAD + 180;
  return {
    azimuth: ((azimuth % 360) + 360) % 360,
    altitude: asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(hour)) / RAD,
  };
}

export function sunPosition(ms, lat, lon) {
  const d = daysSince2000(ms);
  return horizontal(sunCoords(d), d, lat, lon);
}

export function moonPosition(ms, lat, lon) {
  const d = daysSince2000(ms);
  return horizontal(moonCoords(d), d, lat, lon);
}

/** phase: 0 = Neumond, 0.25 = zunehmender Halbmond, 0.5 = Vollmond, 0.75 = abnehmend. fraction: beleuchteter Anteil. */
export function moonPhase(ms) {
  const d = daysSince2000(ms);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const apart = acos(sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra));
  const inc = atan2(SUN_KM * sin(apart), m.km - SUN_KM * cos(apart));
  const side = atan2(cos(s.dec) * sin(s.ra - m.ra), sin(s.dec) * cos(m.dec) - cos(s.dec) * sin(m.dec) * cos(s.ra - m.ra));
  return { fraction: (1 + cos(inc)) / 2, phase: 0.5 + (0.5 * inc * (side < 0 ? -1 : 1)) / PI };
}

const PHASES = ['Neumond', 'zunehmende Sichel', 'zunehmender Halbmond', 'zunehmender Mond', 'Vollmond', 'abnehmender Mond', 'abnehmender Halbmond', 'abnehmende Sichel'];
export const moonName = (phase) => PHASES[Math.round(phase * 8) % 8];
