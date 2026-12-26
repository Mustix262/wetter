/* Die Wetterlage als Nummer nach WMO: Text, Symbol und Art des Niederschlags. */

const CODES = { // [Text am Tag, Text nachts (falls anders), Symbol]
  0: ['Sonnig', 'Klar', 'clear'],
  1: ['Meist sonnig', 'Meist klar', 'fair'],
  2: ['Teils bewölkt', null, 'partly'],
  3: ['Bedeckt', null, 'cloudy'],
  45: ['Nebel möglich', null, 'fog'], // „möglich“, weil kein Modell Nebel zuverlässig vorhersagt (README)
  48: ['Nebel und Reif möglich', null, 'fog'],
  51: ['Leichter Nieselregen', null, 'drizzle'],
  53: ['Nieselregen', null, 'drizzle'],
  55: ['Starker Nieselregen', null, 'rain'],
  56: ['Gefrierender Niesel', null, 'ice'],
  57: ['Gefrierender Niesel', null, 'ice'],
  61: ['Leichter Regen', null, 'rain'],
  63: ['Regen', null, 'rain'],
  65: ['Starker Regen', null, 'heavy'],
  66: ['Gefrierender Regen', null, 'ice'],
  67: ['Gefrierender Regen', null, 'ice'],
  71: ['Leichter Schneefall', null, 'snow'],
  73: ['Schneefall', null, 'snow'],
  75: ['Starker Schneefall', null, 'heavysnow'],
  77: ['Schneegriesel', null, 'snow'],
  80: ['Leichte Schauer', null, 'showers'],
  81: ['Schauer', null, 'showers'],
  82: ['Kräftige Schauer', null, 'heavy'],
  85: ['Schneeschauer', null, 'snowshowers'],
  86: ['Kräftige Schneeschauer', null, 'heavysnow'],
  95: ['Gewitter', null, 'storm'],
  96: ['Gewitter mit Hagel', null, 'storm'],
  99: ['Schweres Gewitter mit Hagel', null, 'storm'],
};

export function describe(code, isDay = true) {
  const [day, night, icon] = CODES[code] ?? ['Unbekannt', null, 'cloudy'];
  return { text: isDay ? day : night ?? day, icon, isDay: Boolean(isDay) };
}
export const isSnow = (code) => [71, 73, 75, 77, 85, 86].includes(code);
export const isIce = (code) => [56, 57, 66, 67].includes(code);
export const isWet = (code) => code >= 51;
export const isFog = (code) => code === 45 || code === 48;

/** Nummer für trockenes Wetter, cloud: Bewölkung von 0 bis 1 */
export const skyCode = (cloud) => (cloud < 0.2 ? 0 : cloud < 0.5 ? 1 : cloud < 0.8 ? 2 : 3);

const FALLS = { // [Nummern von leicht bis stark, Grenzen dazwischen in mm pro Stunde]
  drizzle: [[51, 53], [0.3]],
  rain: [[61, 63, 65], [2.5, 10]],
  showers: [[80, 81, 82], [2.5, 10]],
  snow: [[71, 73, 75], [1, 5]],
  snowshowers: [[85, 86], [1]],
  ice: [[66], []],
  storm: [[95], []],
};
/** Art des Niederschlags zu einer Nummer oder null, wenn nichts fällt */
export function fallOf(code) {
  if (!isWet(code)) return null;
  if (isIce(code)) return 'ice';
  return code >= 95 ? 'storm' : code >= 85 ? 'snowshowers' : code >= 80 ? 'showers' : code >= 71 ? 'snow' : code >= 61 ? 'rain' : 'drizzle';
}
/** Nummer zu Art und Stärke */
export function fallCode(fall, rate) {
  const [codes, limits] = FALLS[fall];
  return codes[limits.filter((limit) => rate >= limit).length];
}
