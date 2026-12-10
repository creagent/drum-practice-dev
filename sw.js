const CACHE_PREFIX = 'rhythm-dev-';
const CACHE_NAME = CACHE_PREFIX + 'v14';
const APP_FILES = ['./', './index.html', './acoustic.js?v=10', './melodies.js?v=10', './beats.js?v=14', './manifest.webmanifest', './icon-192.png', './icon-512.png', './assets/paradiddles/single.png', './assets/paradiddles/double.png', './assets/paradiddles/triple.png', './assets/paradiddles/paradiddle-diddle.png', './assets/paradiddles/single-1-accents.png', './assets/paradiddles/single-2-accents.png', './assets/paradiddles/single-3-accents.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_FILES.map(path => new Request(path, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== 'rhythm-dev-samples-v1')
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin ||
      !url.href.startsWith(self.registration.scope)) return;

  // Refresh scripts with the page so an old worker cannot pair fresh HTML with stale code.
  const navigation = event.request.mode === 'navigate';
  if (navigation || event.request.destination === 'script') {
    const key = navigation ? './index.html' : event.request;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(event.request, { cache: 'no-cache' });
        if (!response.ok) throw new Error('Page unavailable');
        await cache.put(key, response.clone()).catch(() => {});
        return response;
      } catch {
        return (await cache.match(key)) || Response.error();
      }
    })());
  } else {
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) =>
      (await cache.match(event.request)) || fetch(event.request)
    ));
  }
});
