/* Caches the app shell so the outpost app opens even when the server is briefly unreachable. */
const CACHE = 'dos-outpost-v7';
const SHELL = ['./', 'index.html', 'app.js?v=7', 'style.css?v=7', 'manifest.webmanifest', 'icon-192.png',
  '../shared/dos.js', '../dashboard/vendor/leaflet/leaflet.js', '../dashboard/vendor/leaflet/leaflet.css'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname === '/ws') return;
  // network first, fall back to cache (always fresh when online)
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok && (url.pathname.startsWith('/outpost/') || url.pathname.startsWith('/shared/') ||
        url.pathname.startsWith('/dashboard/vendor/'))) {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match(e.request)));
});
