/* Service worker. FILES and VERSION are filled in by build.mjs. Only app files are cached
   here; the user's data is in IndexedDB and is never touched. */
const VERSION = '__SWVERSION__';
const FILES = __FILES__;
const PREFIX = 'brakoll-app-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  // `reload` skips the HTTP cache, so a new version never mixes with old files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(caches.open(CACHE).then((c) => c.match('./')).then((r) => r || fetch(e.request)));
    return;
  }
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
