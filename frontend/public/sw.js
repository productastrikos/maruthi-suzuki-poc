// The installable phone app moved to /app (see /app-sw.js). This worker only removes the old dashboard-wide
// registration from browsers that installed an earlier version.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k === 'machine-care-v1').map((k) => caches.delete(k))))
    .then(() => self.registration.unregister()))
})
