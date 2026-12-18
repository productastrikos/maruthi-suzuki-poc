// Machine Care service worker (phone app at /app): makes the app installable and keeps the app shell available.
// API calls always go to the network (never cached): data must be current and scoped to the signed-in user.
const CACHE = 'machine-care-app-v1'
const SHELL = ['./', './index.html', './manifest.webmanifest', '../icons/machine-care-192.png', '../icons/machine-care-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.pathname.includes('/api/') || url.origin !== self.location.origin) return
  // network first for pages and built assets, cache as a fallback when offline
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
    return res
  }).catch(() => caches.match(e.request).then((m) => m || caches.match('./index.html'))))
})
