/* Service worker. The build fills in the version and the file list (see vite.config.ts). */
const CACHE = 'net-tools-' + __VERSION__;
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // "reload" skips the HTTP cache, which could still hold the page of the previous deploy.
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Other sites on the same host can have caches too. Only remove our own.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('net-tools-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const cached = (request) => caches.open(CACHE).then((cache) => cache.match(request, { ignoreVary: true }));

/** The page itself: from the network, so a deploy shows up right away. From the copy if that fails or takes too long. */
async function page(request) {
  const copy = await cached('./');
  if (!copy) return fetch(request);
  const slow = new Promise((resolve) => setTimeout(() => resolve(copy.clone()), 3000));
  return Promise.race([fetch(request).catch(() => copy.clone()), slow]);
}

async function fetchAndKeep(request) {
  const response = await fetch(request);
  if (response.ok && new URL(request.url).pathname.includes('/assets/')) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  // File names contain a hash of their content, so the copy is always right.
  else event.respondWith(cached(request).then((hit) => hit || fetchAndKeep(request)));
});
