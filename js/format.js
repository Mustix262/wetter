/* Zahlen, Uhrzeiten, Tage und Himmelsrichtungen, so wie man sie auf Deutsch sagt. */

const missing = (v) => v == null || Number.isNaN(v);

/** Zahl mit Komma und echtem Minuszeichen, ohne „−0“. */
export function num(v, digits = 0) {
  if (missing(v)) return '–';
  const f = 10 ** digits;
  const rounded = Math.round(v * f) / f || 0;
  return rounded.toLocaleString('de-DE', { maximumFractionDigits: digits, useGrouping: false }).replace('-', '−');
}
export const degrees = (v) => `${num(v)}°`;
/** Regenmenge: kleine Mengen mit einer Nachkommastelle, ab 10 mm ohne. */
export const millimetres = (v) => `${num(v, v < 10 ? 1 : 0)} mm`;

/* ---------- Zeit (immer in der Zeitzone des Ortes) ---------- */

export const HOUR = 3600000;

const formats = new Map();
function format(ms, zone, options) {
  const key = `${zone}|${JSON.stringify(options)}`;
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat('de-DE', { ...options, timeZone: zone }));
  return formats.get(key).format(ms);
}

export const clock = (ms, zone) => format(ms, zone, { hour: '2-digit', minute: '2-digit' });
export const hourOf = (ms, zone) => Number(format(ms, zone, { hour: 'numeric', hourCycle: 'h23' }).replace(/\D/g, ''));
const minuteOf = (ms, zone) => Number(format(ms, zone, { minute: 'numeric' }).replace(/\D/g, ''));
/** Stunde mit Bruchteil, z. B. 17.5 für 17:30 Uhr. */
export const clockHours = (ms, zone) => hourOf(ms, zone) + minuteOf(ms, zone) / 60;
const weekday = (ms, zone) => format(ms, zone, { weekday: 'long' });

function dayNumber(ms, zone) {
  const [day, month, year] = format(ms, zone, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('.').map(Number);
  return Date.UTC(year, month - 1, day) / 86400000;
}
/** Kalendertage Abstand: 0 = heute, 1 = morgen, −1 = gestern. Stimmt auch bei der Zeitumstellung. */
export const dayOffset = (ms, zone, now) => dayNumber(ms, zone) - dayNumber(now, zone);
export function dayName(ms, zone, now) {
  const offset = dayOffset(ms, zone, now);
  return offset === 0 ? 'heute' : offset === 1 ? 'morgen' : offset === -1 ? 'gestern' : weekday(ms, zone);
}

/** „18 Uhr“ oder „18:30 Uhr“ */
export const oclock = (ms, zone) => (minuteOf(ms, zone) === 0 ? `${hourOf(ms, zone)} Uhr` : `${clock(ms, zone)} Uhr`);
/** „heute 18 Uhr“, „morgen 7:30 Uhr“, „Dienstag 12 Uhr“ */
export const dayAndTime = (ms, zone, now) => `${dayName(ms, zone, now)} ${oclock(ms, zone)}`;

/** Tageszeit in Worten: „am Abend“, „morgen früh“, „in der Nacht“ */
export function partOfDay(ms, zone, now) {
  const h = hourOf(ms, zone);
  if (h >= 23 || h < 5) return 'in der Nacht';
  const [today, later] = h < 10 ? ['am Morgen', 'früh'] : h < 12 ? ['am Vormittag', 'Vormittag'] : h < 14 ? ['am Mittag', 'Mittag'] : h < 18 ? ['am Nachmittag', 'Nachmittag'] : ['am Abend', 'Abend'];
  const offset = dayOffset(ms, zone, now);
  return offset === 0 ? today : offset === 1 ? `morgen ${later}` : `am ${weekday(ms, zone)}`;
}

/** Dauer: „8 Std. 9 Min.“ */
export function duration(ms) {
  const minutes = Math.round(ms / 60000);
  return `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
}

/* ---------- Wind ---------- */

const DIRECTIONS = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];
export const direction = (deg) => DIRECTIONS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

const BEAUFORT = [
  [1, 'Windstille'], [6, 'leiser Zug'], [12, 'leichte Brise'], [20, 'schwache Brise'], [29, 'mäßige Brise'], [39, 'frische Brise'], [50, 'starker Wind'],
  [62, 'steifer Wind'], [75, 'stürmischer Wind'], [89, 'Sturm'], [103, 'schwerer Sturm'], [118, 'orkanartiger Sturm'], [Infinity, 'Orkan'],
];
export const windName = (kmh) => BEAUFORT.find(([limit]) => Math.round(kmh) < limit)[1];

export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
