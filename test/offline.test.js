/* Prüft, was sonst erst auf dem Handy auffällt: fehlende Dateien, gesperrte Adressen, vergessene Namen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const list = (folder, pattern) => readdirSync(new URL(folder, root)).filter((f) => pattern.test(f)).map((f) => folder + f);
const scripts = list('js/', /\.js$/);
const code = scripts.map(read).join('\n');
const [index, privacy, worker] = ['index.html', 'datenschutz.html', 'sw.js'].map(read);

const policy = (html) => Object.fromEntries(html.match(/Content-Security-Policy" content="([^"]+)"/)[1].split('; ').map((part) => {
  const [name, ...values] = part.split(' ');
  return [name, values];
}));
const hosts = (text) => [...new Set([...text.matchAll(/https:\/\/[\w.-]+/g)].map((m) => m[0]))];

test('Der Offline-Speicher kennt jede Datei der App, und jede davon gibt es', () => {
  const files = [...worker.matchAll(/^ {2}'\.\/([^']*)',$/gm)].map((m) => m[1]).filter(Boolean);
  const needed = ['index.html', 'datenschutz.html', 'style.css', 'manifest.webmanifest', ...scripts, ...list('fonts/', /woff2$/), ...list('icons/', /./), ...list('vendor/leaflet/', /\.(js|css)$/)];
  assert.deepEqual([...files].sort(), needed.sort());
  files.forEach((file) => assert.ok(existsSync(new URL(file, root)), file));
});

test('Service Worker rührt fremde Speicher unter derselben Adresse nicht an', () => {
  assert.match(worker, /const VERSION = 'wetter-v\d+'/);
  assert.match(worker, /key\.startsWith\('wetter-'\) && key !== VERSION/);
});

test('Die Seite darf genau die Dienste ansprechen, die der Code benutzt', () => {
  const { 'connect-src': connect, 'img-src': images } = policy(index);
  const used = hosts(read('js/api.js')).sort();
  assert.deepEqual(connect.filter((v) => v.startsWith('https')).sort(), used);
  assert.deepEqual(images, ["'self'", 'data:', 'https://sgx.geodatenzentrum.de', 'https://tilecache.rainviewer.com']);
});

test('Nichts eingebettet: kein Skript, kein Stil und kein onclick im HTML (die Sicherheitsregel würde es sperren)', () => {
  for (const html of [index, privacy]) {
    assert.equal(policy(html)['default-src'][0], "'none'");
    assert.doesNotMatch(html, /unsafe|\sstyle=|<style|<script(?![^>]*\ssrc=)|\son\w+=/);
  }
  assert.doesNotMatch(code, /style="|style='|\beval\(|new Function|document\.write|insertAdjacentHTML/);
});

test('Skripte, Schriften und Stile kommen nie von fremden Servern', () => {
  for (const html of [index, privacy]) {
    const sources = [...html.matchAll(/<(?:script|link|img)[^>]*\s(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    sources.forEach((s) => assert.doesNotMatch(s, /^(https?:)?\/\//, s));
  }
  assert.doesNotMatch(read('style.css'), /https?:|@import/);
});

test('Jedes Element und jedes Symbol, das der Code anspricht, gibt es in index.html', () => {
  const ids = new Set([...index.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  [...code.matchAll(/\$\('([^']+)'\)/g)].forEach(([, id]) => assert.ok(ids.has(id), id));
  [...index.matchAll(/href="#([^"]+)"/g)].forEach(([, id]) => assert.ok(ids.has(id), id));
  [...code.matchAll(/\bicon\('([^']+)'\)/g)].forEach(([, name]) => assert.ok(ids.has(`i-${name}`), name));
});

test('Symbole für den Startbildschirm sind da', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  manifest.icons.forEach(({ src }) => assert.ok(existsSync(new URL(src, root)), src));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  const size = (file) => readFileSync(new URL(file, root)).readUInt32BE(16);
  assert.deepEqual(['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'].map(size), [192, 512, 180]);
});

test('Der Datenschutztext nennt jeden Dienst, der Daten bekommt', () => {
  ['Open-Meteo', 'Bright Sky', 'Bundesamt für Kartographie', 'RainViewer', 'GitHub'].forEach((name) => assert.ok(privacy.includes(name), name));
});
