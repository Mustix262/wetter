/*
 * Fallender Regen und Schnee. Eine kleine Kachel wird über die ganze Fläche wiederholt und per CSS genau um
 * eine Kachelhöhe verschoben. Das macht die Grafikkarte allein: ruckelfrei und ohne den Akku zu belasten.
 */

const TILE = { width: 260, height: 320 };

/** Tropfen je Kachel: Niesel wenig und kurz, Starkregen dicht und lang. */
function rainKind(code, amount) {
  if (code >= 51 && code <= 57 && amount < 1) return { count: 9, length: 9 };
  if (code === 65 || code === 82 || code >= 95 || amount >= 7) return { count: 30, length: 24 };
  if (code === 63 || code === 81 || amount >= 2) return { count: 20, length: 19 };
  return { count: 12, length: 15 };
}
const snowCount = (code) => (code === 75 || code === 86 ? 30 : code === 73 ? 20 : 13);

/** Gleichmäßig gestreute Punkte: je Spalte einer, die Höhe springt im Goldenen Schnitt. */
const spread = (count, shift) => Array.from({ length: count }, (_, i) => [
  ((i + 0.5) / count) * TILE.width,
  ((i * 0.618034 + shift) % 1) * TILE.height,
]);

const tile = (content) => `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE.width}" height="${TILE.height}">${content}</svg>`;

function drops({ count, length }, near) {
  const size = near ? 1 : 0.65;
  const end = (y) => (y + length * size).toFixed(1);
  const d = spread(near ? count : Math.round(count * 1.4), near ? 0 : 0.37)
    // Was unten übersteht, oben noch einmal zeichnen: sonst sähe man die Kachelkante
    .flatMap(([x, y]) => (y + length * size > TILE.height ? [[x, y], [x, y - TILE.height]] : [[x, y]]))
    .map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}V${end(y)}`).join('');
  return tile(`<path d="${d}" stroke="#fff" stroke-opacity="${near ? 0.5 : 0.3}" stroke-width="${near ? 2 : 1.4}" stroke-linecap="round"/>`);
}

function flakes(count, near) {
  const r = (i) => (near ? 2.6 : 1.5) + (i % 3) * 0.5;
  return tile(`<g fill="#fff" fill-opacity="${near ? 0.9 : 0.6}">${spread(near ? count : Math.round(count * 1.5), near ? 0 : 0.37)
    .map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${Math.min(TILE.height - 4, Math.max(4, y)).toFixed(1)}" r="${r(i)}"/>`).join('')}</g>`);
}

/**
 * Beschreibung der beiden Ebenen (hinten, vorne) oder null, wenn nichts fällt.
 * slant: Neigung in Grad (positiv = Tropfen treiben nach links), seconds: Dauer für eine Kachelhöhe
 */
export function drawFall({ falling, code, amount, wind, windX }) {
  if (!falling) return null;
  const snow = falling === 'snow';
  const slant = Math.max(-32, Math.min(32, windX * Math.min(wind, 60) * (snow ? 0.9 : 0.55) * -1));
  const layer = (near) => ({
    svg: snow ? flakes(snowCount(code), near) : drops(rainKind(code, amount), near),
    seconds: snow ? (near ? 7 : 11) : (near ? 0.75 : 1.05),
  });
  return { kind: falling, slant: Math.round(slant), tile: TILE, layers: [layer(false), layer(true)] };
}
