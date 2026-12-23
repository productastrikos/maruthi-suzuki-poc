// Machine Care service worker (phone app at /app/): makes the app installable and keeps the app shell available offline.
// It lives at /app-sw.js, NOT under /app/: a real /app/ folder in dist makes `serve -s` list that folder instead of
// answering /app/ with index.html (the bug that broke /app on the server). Registered with scope /app/ from src/main.tsx.
// API calls always go to the network (never cached): data must be current and scoped to the signed-in user.
const CACHE = 'machine-care-app-v2'
const SHELL = ['/app/', '/machine-care.webmanifest', '/icons/machine-care-192.png', '/icons/machine-care-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => undefined).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.pathname.includes('/api/') || url.origin !== self.location.origin) return
  // network first for pages and built assets, cache as a fallback when offline
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
    return res
  }).catch(() => caches.match(e.request).then((m) => m || caches.match('/app/'))))
})
