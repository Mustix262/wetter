/*
 * Service Worker: speichert die Dateien der App, damit sie sofort und auch ohne Netz startet.
 * Wetterdaten speichert er nicht, das macht js/store.js.
 *
 * Bei JEDER Änderung an der App VERSION erhöhen, sonst kommt sie auf den Handys nicht an.
 * Neue Dateien in FILES eintragen (test/offline.test.js prüft, ob eine fehlt).
 */
const VERSION = 'wetter-v4';
const FILES = [
  './',
  './index.html',
  './datenschutz.html',
  './style.css',
  './manifest.webmanifest',
  './js/air.js',
  './js/api.js',
  './js/app.js',
  './js/astro.js',
  './js/chart.js',
  './js/codes.js',
  './js/dom.js',
  './js/fall.js',
  './js/format.js',
  './js/icons.js',
  './js/mix.js',
  './js/nowcast.js',
  './js/outlook.js',
  './js/palette.js',
  './js/radar.js',
  './js/radar-data.js',
  './js/scene.js',
  './js/store.js',
  './js/views.js',
  './js/warnings.js',
  './js/weather.js',
  './fonts/jost.woff2',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/leaflet.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' = am Browser-Cache vorbei direkt vom Server, damit nie alte und neue Dateien gemischt werden
  const fresh = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

// Nur eigene alte Versionen löschen: Unter derselben Adresse (mustix262.github.io) liegen noch andere Apps.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('wetter-') && key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Eigene Dateien kommen immer aus dem Speicher dieser Version. Anfragen an Wetterdienste laufen hier nicht durch.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(caches.open(VERSION).then(async (cache) => {
    const stored = await cache.match(request, { ignoreSearch: true });
    if (stored) return stored;
    try {
      return await fetch(request);
    } catch {
      return (request.mode === 'navigate' && await cache.match('./index.html')) || Response.error();
    }
  }));
});
