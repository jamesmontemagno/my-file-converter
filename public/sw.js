// Retire the old worker at its original URL. The new site never registers one.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.delete(`workbox-precache-v2-${self.registration.scope}`),
    self.registration.unregister(),
  ]));
});
