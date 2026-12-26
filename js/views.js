/*
 * Baut die einzelnen Abschnitte der Seite aus fertigen Daten. Hier wird nichts geladen und nichts gespeichert.
 */
import { moonName, moonPhase } from './astro.js';
import { dayText, hourText, mountHours } from './chart.js';
import { describe } from './codes.js';
import { $, h, icon } from './dom.js';
import { HOUR, capital, clock, dayAndTime, dayName, dayOffset, degrees, direction, duration, hourOf, millimetres, num, oclock, windName } from './format.js';
import { weatherIcon } from './icons.js';
import { keyOf } from './store.js';
import { LEVELS } from './warnings.js';
import { hoursOfDay, pressureTrend, uvName } from './weather.js';

/* ---------- Kopf ---------- */

/** Orte als Reiter: der gezeigte steht links, die anderen folgen und lassen sich zur Seite schieben. */
export function showPlaces(places, current, onselect) {
  const nav = $('places');
  const key = JSON.stringify([places, current]);
  if (nav.dataset.key === key) return; // nicht neu bauen, sonst springt die Reihe beim Auffrischen zurück
  nav.dataset.key = key;
  nav.replaceChildren(...places.map((p) => h('button', {
    type: 'button', 'aria-current': keyOf(p) === keyOf(current) && Boolean(p.gps) === Boolean(current.gps) ? 'true' : null, onclick: () => onselect(p),
  }, p.gps ? icon('here') : null, h('span', {}, p.name))));
  const active = nav.querySelector('[aria-current]');
  if (active) nav.scrollLeft = active.offsetLeft - nav.offsetLeft;
}

export function showStar(saved, name) {
  $('star').setAttribute('aria-pressed', saved);
  $('star').setAttribute('aria-label', saved ? `${name} vergessen` : `${name} merken`);
}

/** weather: Werte für jetzt oder für eine gewählte Stunde */
export function showNow(weather, { stand, today }) {
  const { text } = describe(weather.code, weather.isDay);
  $('stand').textContent = stand;
  $('temp').textContent = degrees(weather.temp);
  $('cond').textContent = text;
  $('feels').textContent = `Gefühlt ${degrees(weather.feels)}${today ? `, heute ${degrees(today.min)} bis ${degrees(today.max)}` : ''}`;
}

/* ---------- Regen in den nächsten zwei Stunden ---------- */

function dropsChart(steps, now, zone) {
  const [width, height, base] = [360, 78, 54];
  const [from, to] = [now, now + 2 * HOUR];
  const x = (t) => ((Math.max(from, Math.min(to, t)) - from) / (to - from)) * width;
  const most = Math.max(4, ...steps.map((s) => s.rate));
  const bars = steps.filter((s) => s.rate >= 0.1 && x(s.to) - x(s.from) > 3).map((s) => {
    const size = Math.max(3, Math.sqrt(s.rate / most) * (base - 4)); // Wurzel: auch leichter Regen bleibt sichtbar
    return `<rect x="${(x(s.from) + 0.75).toFixed(1)}" y="${(base - size).toFixed(1)}" width="${(x(s.to) - x(s.from) - 1.5).toFixed(1)}" height="${size.toFixed(1)}" rx="2"/>`;
  }).join('');
  const labels = [0, 30, 60, 90, 120].map((min) => `<text x="${(min / 120) * width}" y="${height - 6}">${min ? clock(from + min * 60000, zone) : 'Jetzt'}</text>`).join('');
  return `<svg viewBox="0 0 ${width} ${height}">${bars}<path d="M0 ${base + 0.5}H${width}"/>${labels}</svg>`;
}

/** outlook: Ergebnis von outlook() */
export function showSoon({ title, text, wet, steps }, now, zone) {
  $('soon').replaceChildren(h('div', { class: 'wrap' },
    h('h2', {}, title),
    wet ? h('div', { class: 'drops', role: 'img', 'aria-label': `Verlauf bis ${clock(now + 2 * HOUR, zone)} Uhr: ${title}`, svg: dropsChart(steps, now, zone) }) : null,
    h('p', {}, text)));
}

/* ---------- Warnungen ---------- */

function warningTime(w, now, zone) {
  const at = (ms) => (dayOffset(ms, zone, now) === 0 ? oclock(ms, zone) : dayAndTime(ms, zone, now));
  const until = w.to ? `bis ${at(w.to)}` : 'bis auf Weiteres';
  return w.from > now ? `ab ${at(w.from)} ${until}` : until;
}

/** alerts: { state: 'loading' | 'ok' | 'outside' | 'error', list, at } */
export function showWarnings(alerts, now, zone) {
  const line = (...content) => h('div', { class: 'wrap' }, h('p', { class: 'nowarning' }, ...content));
  const dwd = () => h('a', { href: 'https://www.dwd.de/warnungen' }, 'dwd.de/warnungen');
  const list = alerts.list.filter((w) => w.to == null || w.to > now);
  const box = $('warnings');
  const open = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.key)); // beim Auffrischen offen lassen

  box.replaceChildren(...list.map((w) => {
    const key = `${w.title}${w.from}`;
    return h('details', { class: `warning level-${w.level}`, 'data-key': key, open: open.has(key) },
      h('summary', {}, h('div', { class: 'wrap' }, icon('warning'),
        h('div', {}, h('b', {}, w.title), h('span', {}, `${LEVELS[w.level]}Stufe ${w.level} von 4, ${warningTime(w, now, zone)}`)), icon('down'))),
      h('div', { class: 'wrap body' }, h('p', {}, w.text), w.advice ? h('p', {}, w.advice) : null));
  }));

  if (alerts.state === 'error') box.append(line(icon('warning'), h('span', {}, list.length ? `Warnungen von ${clock(alerts.at, zone)} Uhr, neuere sind gerade nicht erreichbar: ` : 'Amtliche Warnungen sind gerade nicht erreichbar: ', dwd())));
  else if (alerts.state === 'outside') box.append(line('Amtliche Warnungen gibt es hier nur für Deutschland.'));
  else if (alerts.state === 'ok' && !list.length) box.append(line(icon('check'), 'Keine amtlichen Warnungen'));
}

/* ---------- Stunden ---------- */

const nightsOf = (days) => days.map((d, i) => [d.sunset, days[i + 1]?.sunrise ?? d.sunrise + 24 * HOUR])
  .concat(days.length ? [[days[0].sunset - 24 * HOUR, days[0].sunrise]] : []);

export function hoursView(el, hours, { zone, now, days, onpick }) {
  return mountHours(el, hours, { zone, now, nights: nightsOf(days), onpick });
}

export function showHoursTable(hours, zone, now) {
  const row = (p, i) => h('tr', {},
    h('th', { scope: 'row' }, i && hourOf(p.time, zone) ? oclock(p.time, zone) : dayAndTime(p.time, zone, now)),
    h('td', { class: 'number' }, degrees(p.temp)), h('td', {}, describe(p.code, p.isDay).text),
    h('td', { class: 'number' }, p.rain >= 0.05 ? num(p.rain, 1) : '0'), h('td', { class: 'number' }, p.prob == null ? '–' : `${num(p.prob)} %`), h('td', { class: 'number' }, num(p.wind)));
  $('hours-table').replaceChildren(h('div', { class: 'scroll', tabindex: 0, role: 'group', 'aria-label': 'Tabelle der Stundenwerte' }, h('table', {},
    h('thead', {}, h('tr', {}, ...['Zeit', 'Temperatur', 'Wetter', 'Regen (mm)', 'Risiko', 'Wind (km/h)'].map((t, i) => h('th', { scope: 'col', class: i === 0 || i === 2 ? null : 'number' }, t)))),
    h('tbody', {}, ...hours.map(row)))));
}

/* ---------- Tage ---------- */

function dayDetails(el, day, data, now) {
  const hours = hoursOfDay(data, data.days.find((d) => d.time === day.time));
  const after = data.hours[data.hours.indexOf(hours.at(-1)) + 1];
  if (after) hours.push(after); // eine Stunde mehr als Endpunkt der Linie
  const summary = dayText(day, data.zone);
  const text = h('p', {}, summary);
  const chart = h('div', { class: 'hours' });
  el.replaceChildren(h('div', { class: 'readout' }, text), chart);
  if (hours.length > 3) hoursView(chart, hours, { zone: data.zone, now, days: data.days, onpick: (i) => { text.textContent = i == null ? summary : hourText(hours[i], data.zone); } });
}

export function showDays(days, data, now) {
  const list = $('days');
  $('one-model').hidden = Boolean(data.mixed);
  const open = new Set([...list.querySelectorAll('details[open]')].map((d) => d.dataset.day));
  const low = Math.min(...days.map((d) => d.min));
  const span = Math.max(1, Math.max(...days.map((d) => d.max)) - low);

  list.replaceChildren(...days.map((day) => {
    const name = capital(dayName(day.time + 12 * HOUR, data.zone, now));
    const bar = h('i');
    const spoken = (text) => h('span', { class: 'quiet' }, text); // nur für Vorlese-Programme
    const min = h('span', { class: 'low' }, degrees(day.min));
    const max = h('span', { class: 'high' }, degrees(day.max));
    const [from, to] = [((day.min - low) / span) * 100, ((day.max - low) / span) * 100];
    bar.style.left = min.style.left = `${from}%`;
    bar.style.right = `${100 - to}%`;
    max.style.left = `${to}%`;
    const inside = h('div', { class: 'inside' });
    const item = h('details', { class: 'day', 'data-day': day.time },
      h('summary', {}, h('span', {}, name), spoken(`: ${describe(day.code).text}, `), h('span', { svg: weatherIcon(day.code, true) }),
        h('span', { class: 'prob' }, ...(day.prob >= 10 ? [`${num(day.prob)} %`, spoken(' Regenrisiko, ')] : [])),
        h('span', { class: 'range' }, bar, min, spoken(' bis '), max)),
      inside);
    const fill = () => { if (item.open && !inside.hasChildNodes()) dayDetails(inside, day, data, now); };
    item.addEventListener('toggle', fill);
    item.open = open.has(String(day.time));
    fill();
    return h('li', {}, item);
  }));
}

/* ---------- Einzelheiten ---------- */

export function showFacts(weather, data, day, now) {
  const { zone } = data;
  const arrow = icon('wind');
  arrow.style.transform = `rotate(${(weather.windFrom ?? 0) + 180}deg)`; // Pfeil zeigt, wohin der Wind weht
  const trend = pressureTrend(data, now);
  const { phase, fraction } = moonPhase(now);
  const facts = [
    ['Wind', [arrow, `${num(weather.wind)} km/h`], `${capital(windName(weather.wind ?? 0))} aus ${direction(weather.windFrom ?? 0)}`],
    ['Böen', `${num(weather.gust)} km/h`, day ? `heute bis ${num(day.gust)} km/h` : ''],
    ['Niederschlag heute', millimetres(day?.rain), day ? (day.rest >= 0.1 ? `davon noch ${millimetres(day.rest)}` : 'es kommt nichts mehr') : ''],
    ['UV-Index heute', num(day?.uv), day?.uv == null ? '' : `${uvName(day.uv)}${day.uv >= 2.5 ? ', eincremen' : ''}`],
    weather.humidity == null ? null : ['Luftfeuchte', `${num(weather.humidity)} %`, `Taupunkt ${degrees(weather.dew)}`],
    ['Luftdruck', `${num(weather.pressure)} hPa`, trend ?? ''],
    day && day.sunset > day.sunrise ? ['Sonne', `${clock(day.sunrise, zone)} bis ${clock(day.sunset, zone)}`, `${duration(day.sunset - day.sunrise)} Tageslicht`] : null,
    ['Mond', capital(moonName(phase)), `${num(fraction * 100)} % beleuchtet`],
  ];
  $('facts').replaceChildren(...facts.filter(Boolean).map(([name, value, note]) => h('div', {}, h('dt', {}, name), h('dd', {}, value), note ? h('dd', {}, note) : null)));
}

export function showAir(air) {
  const known = air && (air.index != null || air.pollen.length);
  $('air').hidden = !known;
  if (!known) return;
  const parts = [];
  if (air.index != null) parts.push(h('p', {}, h('b', {}, `Die Luft ist ${air.name}. `), `Index ${num(air.index)}, Feinstaub ${num(air.fine)} und ${num(air.dust)} µg/m³ (PM2,5 und PM10), Ozon ${num(air.ozone)} µg/m³.`));
  const by = (level) => air.pollen.filter((p) => p.level === level).map((p) => p.name).join(', ');
  const pollen = ['hoch', 'mittel', 'gering'].filter((l) => by(l)).map((l) => `${l}: ${by(l)}`).join('; ');
  parts.push(h('p', {}, pollen ? [h('b', {}, 'Pollen '), `${pollen}.`] : 'Pollen: zurzeit keine nennenswerten.'));
  $('air-text').replaceChildren(...parts);
}
