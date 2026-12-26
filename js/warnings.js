/*
 * Amtliche Warnungen des Deutschen Wetterdienstes, geholt über Bright Sky.
 * Der DWD schreibt Ereignisse in Großbuchstaben („SCHWERE STURMBÖEN“). Hier werden normale Wörter daraus.
 */

/** Vorsatz für die Stufe: Ab Stufe 3 spricht der DWD von Unwetter. */
export const LEVELS = [null, '', '', 'Unwetter, ', 'Extremes Unwetter, '];
const LEVEL_OF = { minor: 1, moderate: 2, severe: 3, extreme: 4 };

// Nur mit Endung: „STARKER“ wird klein geschrieben, „STARKREGEN“ nicht
const ADJECTIVE = /^(?:schwer|stark|extrem|heftig|ergiebig|leicht|streng|orkanartig|gefrierend|verbreitet|markant|hoh|erhöht|dicht|mäßig)(?:e[rsmn]?)?$/i;
const SPECIAL = { 'UV-INDEX': 'Hohe UV-Strahlung', BÖEN: 'Windböen', TAUWETTER: 'Starkes Tauwetter' };

export function eventName(event) {
  const text = String(event ?? '').trim();
  if (SPECIAL[text]) return SPECIAL[text];
  return text.split(/\s+/).map((word, i) => {
    if (word !== word.toUpperCase()) return word; // „mit“, „und“, „extrem heftigem“ stehen schon richtig da
    const lower = word.toLowerCase();
    if (i > 0 && ADJECTIVE.test(word)) return lower;
    return lower.replace(/(^|-)(\p{L})/gu, (_, dash, letter) => dash + letter.toUpperCase()).replace(/^Uv-/, 'UV-');
  }).join(' ');
}

/** Ortsname aus der Antwort: Stadtteile zählen als ihre Stadt, amtliche Zusätze fallen weg. */
export function placeName(location) {
  if (!location) return null;
  const { warn_cell_id: cell, name, district } = location;
  if (String(cell).startsWith('7') && district) return district;
  return name?.replace(/^(?:Gemeindefreies Gebiet|Gemeinde|Hansestadt|Landeshauptstadt|Große Kreisstadt|Kreisstadt|Stadt|Markt|Flecken)\s+/, '') || null;
}

const time = (iso) => (iso ? Date.parse(iso) : null);

/** Warnungen, die gelten oder noch kommen, die stärkste zuerst. */
export function readAlerts(raw, now) {
  if (!Array.isArray(raw?.alerts)) throw new Error('Warnungen unvollständig');
  const seen = new Set();
  return raw.alerts
    .filter((a) => a.status !== 'test')
    .map((a) => ({
      level: LEVEL_OF[a.severity] ?? 1,
      title: eventName(a.event_de),
      from: time(a.onset),
      to: time(a.expires),
      text: a.description_de?.trim() ?? '',
      advice: a.instruction_de?.trim() ?? '',
    }))
    .filter((w) => {
      const key = `${w.title}|${w.from}|${w.text}`;
      return !seen.has(key) && seen.add(key) && (w.to == null || w.to > now);
    })
    .sort((a, b) => b.level - a.level || a.from - b.from);
}
