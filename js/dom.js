/* Kleine Helfer für die Oberfläche. Texte von fremden Diensten kommen nur über textContent auf die Seite, nie als HTML. */

export const $ = (id) => document.getElementById(id);

/** Element bauen: h('button', { class: 'round', onclick: … }, 'Text', anderesElement) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'svg') el.innerHTML = value; // nur eigene Zeichnungen aus icons.js, scene.js, chart.js
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false && c !== ''));
  return el;
}

/** Symbol aus der Sammlung am Anfang von index.html */
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}
