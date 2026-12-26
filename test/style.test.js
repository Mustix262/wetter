import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrast } from './helpers.js';

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const variables = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const light = variables(css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)')));
const dark = { ...light, ...variables(css.slice(css.indexOf('@media (prefers-color-scheme: dark)'), css.indexOf('* { box-sizing'))) };
const WHITE = '#ffffff';
const BLACK = '#231600'; // Schrift auf gelben und orangen Warnungen

for (const [name, c] of [['hell', light], ['dunkel', dark]]) {
  const atLeast = (limit, pairs) => pairs.forEach(([a, b]) => {
    const [front, back] = [c[a] ?? a, c[b] ?? b];
    assert.ok(contrast(front, back) >= limit, `${a} auf ${b}: ${contrast(front, back).toFixed(2)}`);
  });

  test(`Schrift ist gut lesbar (${name}): mindestens 4,5:1, Fließtext 7:1`, () => {
    atLeast(7, [['ink', 'page'], ['ink', 'field']]);
    atLeast(4.5, [['soft', 'page'], ['soft', 'field'], ['link', 'page'], [WHITE, 'ground'], [BLACK, 'warn-1'], [BLACK, 'warn-2'], [WHITE, 'warn-3'], [WHITE, 'warn-4'], ['page', 'ink']]);
  });

  test(`Linien und Säulen heben sich ab (${name}): mindestens 3:1`, () => {
    atLeast(3, [['temp', 'page'], ['rain', 'page'], ['w-cloud2', 'page'], ['w-flake', 'page']]);
  });

  test(`Regenstufen (${name}): jede deutlich anders als die vorige, stärker heißt immer weiter weg vom Kartengrund`, () => {
    const ground = name === 'hell' ? '#ffffff' : '#000000';
    const steps = ['r1', 'r2', 'r3', 'r4'].map((r) => contrast(c[r], ground));
    steps.slice(1).forEach((v, i) => assert.ok(v > steps[i] * 1.35, `Stufe ${i + 2}`));
  });
}

test('Jede benutzte Farbe ist auch festgelegt', () => {
  const defined = new Set([...css.matchAll(/--([\w-]+):/g)].map((m) => m[1]));
  [...css.matchAll(/var\(--([\w-]+)\)/g)].forEach(([, name]) => assert.ok(defined.has(name), name));
});

test('Wer Bewegung im Gerät abgeschaltet hat, sieht keine', () => {
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}/);
});
