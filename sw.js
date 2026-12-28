// Raise the number with every release, so devices fetch the new files.
const CACHE = 'library-22';
const FILES = ['./', 'index.html', 'app.css', 'qr.js', 'icons.js', 'app.js', 'nunito.woff2', 'outfit.woff2', 'marcellus.woff2', 'leather.webp', 'walnut-h.webp', 'walnut-v.webp', 'pine-h.webp', 'pine-v.webp', 'birch-h.webp', 'birch-v.webp', 'ebony-h.webp', 'ebony-v.webp', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('library-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
