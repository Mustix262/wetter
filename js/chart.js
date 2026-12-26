/*
 * Stundenverlauf: Symbole, Temperaturlinie und darunter Regensäulen auf gemeinsamer Zeitachse.
 * Zwei getrennte Felder statt zweier Skalen in einem, damit man nichts falsch vergleicht.
 *
 * drawHours() liefert nur SVG-Text (getestet ohne Browser), mountHours() macht daraus ein bedienbares Diagramm.
 */
import { describe } from './codes.js';
import { h } from './dom.js';
import { HOUR, clock, degrees, hourOf, millimetres, num, oclock } from './format.js';
import { symbol } from './icons.js';
import { mainCode } from './weather.js';

const PAD = 18;
const f = (v) => Number(v.toFixed(1)).toString();

/** Weiche Linie durch alle Punkte, die nirgends über die echten Werte hinausschießt (monotone Kurve). */
export function smoothPath(points) {
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangent = points.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a == null || b == null) return a ?? b ?? 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return points.slice(1).reduce((d, [x, y], i) => {
    const [x0, y0] = points[i];
    const third = (x - x0) / 3;
    return `${d}C${f(x0 + third)} ${f(y0 + tangent[i] * third)} ${f(x - third)} ${f(y - tangent[i + 1] * third)} ${f(x)} ${f(y)}`;
  }, `M${f(points[0][0])} ${f(points[0][1])}`);
}

/**
 * hours: n + 1 Stunden (die letzte liefert nur noch den Endpunkt der Linie)
 * nights: [[Sonnenuntergang, Sonnenaufgang], …] in Millisekunden
 */
export function drawHours(hours, { width, zone, now = null, nights = [] }) {
  const count = hours.length - 1;
  const step = (width - 2 * PAD) / count;
  const start = hours[0].time;
  const end = hours[count].time;
  const x = (time) => PAD + ((time - start) / HOUR) * step;

  const temps = hours.map((p) => p.temp);
  const [low, high] = [Math.min(...temps), Math.max(...temps)];
  const room = Math.max(6, high - low); // bei fast gleicher Temperatur keine Zacken vortäuschen
  const middle = (low + high) / 2;
  const y = (temp) => 98 - ((temp - middle) / room) * 58;

  const wettest = Math.max(...hours.slice(0, count).map((p) => p.rain));
  const rainy = wettest >= 0.1;
  const base = 192;
  const tall = (rain) => (rain / Math.max(2, wettest)) * 40;
  const plotEnd = rainy ? base : 142;
  const height = rainy ? 234 : 168;

  // Abschnitte: Grenzen an 0, 3, 6 … Uhr
  const ticks = hours.map((p, i) => i).filter((i) => hourOf(hours[i].time, zone) % 3 === 0);
  const edges = [...new Set([0, ...ticks, count])];

  let svg = nights.map(([dusk, dawn]) => [Math.max(dusk, start), Math.min(dawn, end)]).filter(([a, b]) => b > a)
    .map(([a, b]) => `<rect class="night" x="${f(x(a))}" y="0" width="${f(x(b) - x(a))}" height="${plotEnd}"/>`).join('');

  for (let e = 0; e + 1 < edges.length; e++) {
    const block = hours.slice(edges[e], edges[e + 1]);
    if (block.length * step < 28) continue;
    const mid = (x(block[0].time) + block.length * step + x(block[0].time)) / 2;
    svg += `<svg x="${f(mid - 15)}" y="6" width="30" height="30" viewBox="0 0 32 32">${symbol(mainCode(block), block[Math.floor(block.length / 2)].isDay)}</svg>`;
    const prob = Math.max(...block.map((p) => p.prob ?? 0));
    if (rainy && prob >= 30) svg += `<text class="prob" x="${f(mid)}" y="${base + 16}">${num(prob)}<tspan dx="1.5">%</tspan></text>`; // kleines Prozentzeichen, damit „100 %“ auch auf schmalen Handys passt
  }

  if (low < -0.5 && high > 0.5) {
    svg += `<path class="frost" d="M${PAD} ${f(y(0))}H${f(width - PAD)}"/><text class="frostname" x="${f(width - PAD)}" y="${f(y(0) - 4)}">0°</text>`;
  }
  svg += ticks.map((i) => `<path class="grid" d="M${f(x(hours[i].time))} ${plotEnd}v5"/>`).join('');
  svg += `<path class="axis" d="M${PAD} ${plotEnd}H${f(width - PAD)}"/>`;
  svg += `<path class="line" d="${smoothPath(hours.map((p) => [x(p.time), y(p.temp)]))}"/>`;
  // Zahl über den höchsten Punkt der Umgebung setzen, damit die Linie nicht hindurchläuft
  const above = (i) => Math.min(...hours.slice(Math.max(0, i - 1), i + 2).map((p) => y(p.temp))) - 10;
  svg += ticks.filter((i) => x(hours[i].time) > PAD + 8 && x(hours[i].time) < width - PAD - 8)
    .map((i) => `<text class="value" x="${f(x(hours[i].time))}" y="${f(above(i))}">${num(hours[i].temp)}°</text>`).join('');

  if (rainy) {
    const bar = Math.min(20, step - 2);
    const most = hours.findIndex((p) => p.rain === wettest);
    svg += hours.slice(0, count).map((p, i) => {
      if (p.rain < 0.05) return '';
      const size = Math.max(3, tall(p.rain));
      const r = Math.min(4, bar / 2, size);
      const left = x(p.time) + (step - bar) / 2;
      return `<path class="rain" data-i="${i}" d="M${f(left)} ${base}v${f(r - size)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}h${f(bar - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}V${base}Z"/>`;
    }).join('');
    const label = Math.min(width - PAD - 18, Math.max(PAD + 18, x(hours[most].time) + step / 2));
    svg += `<text class="amount" x="${f(label)}" y="${f(base - tall(wettest) - 6)}">${num(wettest, 1)} mm</text>`;
  }

  const nowX = now != null && now > start && now < end ? x(now) : null;
  svg += ticks.filter((i) => nowX == null || Math.abs(x(hours[i].time) - nowX) > 34)
    .map((i) => `<text class="hour" x="${f(x(hours[i].time))}" y="${height - 6}">${hourOf(hours[i].time, zone)}</text>`).join('');
  if (nowX != null) {
    const left = nowX < PAD + 18; // am Rand linksbündig, sonst mittig unter dem Zeitpunkt
    svg += `<text class="hour now${left ? ' left' : ''}" x="${left ? PAD : f(nowX)}" y="${height - 6}">Jetzt</text>`;
  }
  svg += `<g class="cursor" visibility="hidden"><path d="M0 38V${plotEnd}"/><circle r="5.5"/></g>`;
  return { svg, height, x, y, step, count };
}

/** Eine Stunde in Worten, für die Zeile über dem Diagramm und für Vorlese-Programme */
export function hourText(hour, zone) {
  const rain = hour.rain >= 0.05 ? `, ${num(hour.rain, 1)} mm` : '';
  return `${oclock(hour.time, zone)}: ${num(hour.temp)}°, ${describe(hour.code, hour.isDay).text}${rain}, Wind ${num(hour.wind)} km/h`;
}

/** Ein Tag in Worten. Sind sich die Modelle bei der Temperatur uneinig (doubt aus mix.js), steht die Spanne dabei. */
export function dayText(day, zone) {
  const amount = `${millimetres(day.rain)} Niederschlag`;
  const rain = day.rain < 0.1 ? '' : day.nightly ? `, ${amount} in der Nacht` : day.prob < 50 ? `, vielleicht ${amount}` : `, ${amount}`;
  const unsure = day.doubt >= 2.5 ? `. Höchstwert noch unsicher: ${degrees(day.max - day.doubt)} bis ${degrees(day.max + day.doubt)}` : '';
  return `${describe(day.code).text}, Sonne ${clock(day.sunrise, zone)} bis ${clock(day.sunset, zone)} Uhr, Böen bis ${num(day.gust)} km/h${rain}${unsure}`;
}

/**
 * Diagramm in ein Element setzen. Finger oder Maus darüber ziehen wählt eine Stunde, ebenso die Pfeiltasten.
 * onpick(index oder null) wird bei jeder neuen Stunde gerufen. Rückgabe: { clear, destroy }
 */
export function mountHours(el, hours, { zone, now, nights, onpick }) {
  const slider = h('input', { type: 'range', min: 0, max: hours.length - 2, step: 1, value: 0, 'aria-label': 'Stunde wählen' });
  const plot = h('div', { class: 'plot' });
  el.replaceChildren(plot, slider);
  let chart = null;
  let picked = null;

  const mark = () => {
    const cursor = plot.querySelector('.cursor');
    cursor.setAttribute('visibility', picked == null ? 'hidden' : 'visible');
    plot.querySelector('.rain.on')?.classList.remove('on');
    if (picked == null) return;
    const p = hours[picked];
    cursor.setAttribute('transform', `translate(${chart.x(p.time).toFixed(1)} 0)`);
    cursor.lastElementChild.setAttribute('cy', chart.y(p.temp).toFixed(1));
    plot.querySelector(`.rain[data-i="${picked}"]`)?.classList.add('on');
  };
  const describeSlider = () => slider.setAttribute('aria-valuetext', hourText(hours[Number(slider.value)], zone));
  const pick = (i) => {
    if (i === picked) return;
    picked = i;
    slider.value = i ?? 0;
    describeSlider();
    mark();
    onpick(i);
  };
  const draw = () => {
    const width = Math.round(el.clientWidth);
    if (!width || chart?.width === width) return;
    chart = { ...drawHours(hours, { width, zone, now, nights }), width };
    plot.innerHTML = `<svg width="${width}" height="${chart.height}" viewBox="0 0 ${width} ${chart.height}" aria-hidden="true">${chart.svg}</svg>`;
    mark();
  };

  const at = (event) => {
    const x = event.clientX - plot.getBoundingClientRect().left - PAD;
    return Math.max(0, Math.min(chart.count - 1, Math.floor(x / chart.step)));
  };
  let dragging = false;
  plot.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    dragging = true;
    plot.setPointerCapture(event.pointerId);
    pick(at(event));
  });
  plot.addEventListener('pointermove', (event) => { if (dragging) pick(at(event)); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => plot.addEventListener(type, () => { dragging = false; }));
  slider.addEventListener('input', () => pick(Number(slider.value)));

  describeSlider();
  draw();
  const observer = new ResizeObserver(draw);
  observer.observe(el);
  return { clear: () => { if (picked != null) { picked = null; slider.value = 0; describeSlider(); mark(); } }, destroy: () => observer.disconnect() };
}
