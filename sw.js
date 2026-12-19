// Offline-Cache. Bei jeder neuen Version VERSION erhöhen, damit Geräte das Update laden.
const VERSION = 'watchbox-v18';
const FILES = [
  './', './index.html', './css/app.css', './manifest.webmanifest',
  './js/app.js', './js/db.js', './js/stats.js', './js/charts.js', './js/cropper.js', './js/keypad.js', './js/backup.js', './js/wear.js',
  './icons/icon.svg', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
];

// GitHub Pages erlaubt Browsern, Dateien 10 Minuten zwischenzuspeichern. Ohne 'no-cache'
// könnte ein Update eine Mischung aus neuen und alten Dateien laden (z. B. neue app.js
// mit alter backup.js). 'no-cache' fragt immer beim Server nach, ob die Datei aktuell ist.
const fresh = req => fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' });

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Netzwerk zuerst (damit Updates sofort ankommen), offline aus dem Cache.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fresh(e.request)
      .then(res => {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
