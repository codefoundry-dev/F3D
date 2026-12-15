/*
 * Service worker for the installable delivery page (FOR-425).
 *
 * Registered by the delivery pages with scope `/delivery/`, so it never controls
 * the main app. It does one thing: when the phone has no connection, a page load
 * under /delivery/ gets a plain "you need a connection" page instead of the
 * browser's own error screen. Every request still goes to the network first and
 * nothing from the app or the API is cached: holding a delivery on the phone and
 * sending it later is out of scope (Decision 15, ADR-0008).
 */
const CACHE = 'forethread-delivery-v1';
const OFFLINE_URL = '/delivery-offline.html';
const PRECACHE = [OFFLINE_URL, '/icons/delivery-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('forethread-delivery-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  // Page loads: network first, the offline page only when the network fails.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then((cached) => cached || Response.error()),
      ),
    );
    return;
  }

  // The offline page's own icon.
  const url = new URL(request.url);
  if (url.origin === self.location.origin && PRECACHE.includes(url.pathname)) {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(url.pathname).then((cached) => cached || Response.error()),
      ),
    );
  }
});
