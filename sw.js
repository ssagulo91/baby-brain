/* Service worker: tiene in cache l'app per aprirla subito anche con poca rete.
   Le ricerche (OpenStreetMap, Google) e le mappe passano sempre dalla rete. */
const CACHE = 'baby-brain-v4';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'data.js', 'hours.js', 'bag.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const shell = url.origin === location.origin || url.hostname === 'unpkg.com' || url.hostname.endsWith('gstatic.com') || url.hostname === 'fonts.googleapis.com';
  if (e.request.method !== 'GET' || !shell) return;
  // prima la rete (così gli aggiornamenti arrivano), poi la cache se offline
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
