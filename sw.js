/* HDD Bore — service worker (offline app shell + CDN cache) */
var CACHE = 'hddbore-v15';
var PRECACHE = [
  './',
  'index.html',
  'styles.css',
  'icon.svg',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'js/geom.js',
  'js/app.js',
  'js/bore.js',
  'js/viz.js',
  'vendor/leaflet.css',
  'vendor/leaflet.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(precacheAll).then(function () { return self.skipWaiting(); })
  );
});

function precacheAll(c) {
  return Promise.all(PRECACHE.map(function (u) {
    return c.add(u).catch(function () { /* offline-tolerant */ });
  }));
}

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () {
      // self-heal: an installed app has its OWN cache partition — refill it
      // whenever this context is online, so offline launches always have a copy
      return caches.open(CACHE).then(precacheAll);
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  // map tiles: cache-first (there are many and they never change)
  if (/arcgisonline\.com/.test(req.url)) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        return hit || fetch(req).then(function (res) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
          return res;
        });
      })
    );
    return;
  }

  // app shell + libraries: network-first so updates land straight away,
  // falling back to the cache when offline
  e.respondWith(
    fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') {
          return caches.match('index.html').then(function (h) { return h || OFFLINE_PAGE; });
        }
        return new Response('', { status: 504, statusText: 'offline' });
      });
    })
  );
});

// shown when a context is offline AND has never cached the shell
var OFFLINE_PAGE = new Response(
  '<!DOCTYPE html><html><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>HDD Bore</title></head>' +
  '<body style="font-family:system-ui,sans-serif;background:#0d1520;color:#e7edf4;' +
  'display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px">' +
  '<div><div style="font-size:44px">\u26D1</div>' +
  '<h2>HDD Bore needs one online visit</h2>' +
  '<p style="color:#93a1b3">This device hasn\u2019t cached the app yet. ' +
  'Connect to Wi-Fi once, open HDD Bore, and it will work anywhere after that.</p>' +
  '<button onclick="location.reload()" style="margin-top:8px;padding:10px 22px;border:0;' +
  'border-radius:10px;background:#f2a33c;color:#2a1a05;font-weight:700;font-size:15px">' +
  'Try again</button></div></body></html>',
  { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
);