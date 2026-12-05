// v2: v1 cached every GET forever, map tiles included. Bumping the name
// makes the activate step below delete that old cache.
const CACHE = 'ooh-v2';
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

const PRECACHE = [
  '/',
  '/auth/login',
  '/offline.html',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      // Only our own old caches; others (e.g. Mapbox's 'mapbox-tiles') aren't ours.
      Promise.all(keys.filter(k => k.startsWith('ooh-') && k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;

  const url = new URL(e.request.url);

  // API and Supabase: network only, no caching
  if (url.pathname.startsWith('/api/') || url.hostname.includes('supabase')) return;

  // Navigation requests: network-first with offline fallback
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).catch(() =>
        caches.match('/offline.html').then(r => r || new Response('Offline', { status: 503 }))
      )
    );
    return;
  }

  // Cache-first only for Next.js build files: their names carry a content
  // hash, so a cached copy is never out of date. Everything else (map tiles,
  // photos, files in /public) goes to the network as normal. In development
  // the names don't change between edits, so nothing is cached there.
  if (DEV || url.origin !== self.location.origin || !url.pathname.startsWith('/_next/static/')) return;

  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (!res || res.status !== 200 || res.type === 'opaque') return res;
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return res;
      });
    })
  );
});
