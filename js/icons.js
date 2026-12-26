/*
 * Wettersymbole, selbst gezeichnet im Stil der Landschaft: flache Flächen, die Sonne mit Ring statt mit Strahlen.
 * 32 × 32, Farben kommen aus style.css (hell und dunkel verschieden).
 */
import { describe } from './codes.js';

const sun = (x, y, r) => `<circle class="w-ring" cx="${x}" cy="${y}" r="${r * 1.6}"/><circle class="w-sun" cx="${x}" cy="${y}" r="${r}"/>`;
const moon = (x, y, r) => `<path class="w-moon" transform="translate(${x} ${y}) scale(${r / 10})" d="M3-9.5A10 10 0 1 0 9.5 3 8 8 0 0 1 3-9.5Z"/>`;
const cloud = (x, y, scale, kind = 'w-cloud') => `<path class="${kind}" transform="translate(${x} ${y}) scale(${scale})" d="M5 0a5 5 0 0 1-.7-9.95A7.2 7.2 0 0 1 17.8-12.4 6 6 0 0 1 21 0Z"/>`;
const drop = (x, y, l = 5) => `<path class="w-drop" d="M${x} ${y}l${-l * 0.35} ${l}"/>`;
const flake = (x, y) => `<path class="w-flake" d="M${x} ${y - 2.6}v5.2M${x - 2.25} ${y - 1.3}l4.5 2.6M${x + 2.25} ${y - 1.3}l-4.5 2.6"/>`;
const bolt = '<path class="w-bolt" d="M17.5 17l-5.5 7.2h3.8l-1.8 6 6.5-8.4h-3.9l2.9-4.8Z"/>';

const DRAWINGS = {
  clear: (light) => light(16, 16, 8),
  fair: (light) => light(14, 14, 7.4) + cloud(14.5, 27, 0.62),
  partly: (light) => light(20.5, 11.5, 6) + cloud(2.5, 26.5, 0.98),
  cloudy: () => cloud(11, 18, 0.78, 'w-cloud2') + cloud(2.5, 26.5, 0.98),
  fog: () => cloud(4, 17, 0.92) + '<path class="w-fog" d="M4 21.5h20M8 25.5h20M5 29.5h15"/>',
  drizzle: () => cloud(4, 19, 0.95) + drop(11, 22.5, 3.4) + drop(17, 26, 3.4) + drop(23, 22.5, 3.4),
  rain: () => cloud(4, 19, 0.95) + drop(11, 22.5) + drop(17, 24.5) + drop(23, 22.5),
  heavy: () => cloud(4, 18, 0.95, 'w-cloud2') + drop(9.5, 21.5, 8) + drop(14.5, 21.5, 8) + drop(19.5, 21.5, 8) + drop(24.5, 21.5, 8),
  showers: (light) => light(21, 9, 5) + cloud(3, 20, 0.88) + drop(10, 23.5) + drop(16, 25) + drop(22, 23.5),
  ice: () => cloud(4, 19, 0.95) + drop(11, 22.5) + flake(17, 26.5) + drop(24.5, 22.5),
  snow: () => cloud(4, 18, 0.95) + flake(9.5, 23.5) + flake(16, 27.5) + flake(22.5, 23.5),
  heavysnow: () => cloud(4, 17, 0.95, 'w-cloud2') + flake(8, 22) + flake(16, 22) + flake(24, 22) + flake(12, 28.2) + flake(20, 28.2),
  snowshowers: (light) => light(21, 9, 5) + cloud(3, 19, 0.88) + flake(9.5, 24) + flake(15.5, 28) + flake(21.5, 24),
  storm: () => cloud(4, 18, 0.95, 'w-cloud2') + drop(9.5, 21.5, 6) + bolt + drop(25, 21.5, 6),
};

/** Inhalt eines Symbols, z. B. zum Einbetten in ein Diagramm. */
export function symbol(code, isDay) {
  const { icon } = describe(code, isDay);
  return DRAWINGS[icon](isDay ? sun : moon);
}

/** Fertiges Symbol. Der Text daneben sagt dasselbe, deshalb ist es für Vorlese-Programme stumm. */
export const weatherIcon = (code, isDay, size = 32) => `<svg class="wi" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">${symbol(code, isDay)}</svg>`;
