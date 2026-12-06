// v3: install now stores only the offline page (v2 also stored '/' and
// '/auth/login'; if either redirected or failed, the whole install failed),
// and the build-file cache is trimmed so files from old releases don't pile
// up. Bumping the name makes the activate step below delete the v2 cache.
const CACHE = 'ooh-v3';
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);
const OFFLINE = '/offline.html';
// Build files kept at most. One release needs well under this; older ones are
// dropped first (cache keys keep the order they were added in).
const MAX_ENTRIES = 200;

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      // The offline page is a nice-to-have: never let it block the install.
      .then(c => c.add(new Request(OFFLINE, { cache: 'reload' })).catch(() => {}))
      .then(() => self.skipWaiting())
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

async function trim(cache) {
  const keys = await cache.keys();
  let extra = keys.filter(k => !k.url.endsWith(OFFLINE)).length - MAX_ENTRIES;
  for (const k of keys) {
    if (extra <= 0) break;
    if (k.url.endsWith(OFFLINE)) continue;
    await cache.delete(k);
    extra--;
  }
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;

  const url = new URL(e.request.url);

  // API and Supabase: network only, no caching
  if (url.pathname.startsWith('/api/') || url.hostname.includes('supabase')) return;

  // Navigation requests: network-first with offline fallback
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).catch(() =>
        caches.match(OFFLINE).then(r => r || new Response('You are offline. Check your connection and try again.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))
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
        e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, clone).then(() => trim(c))));
        return res;
      });
    })
  );
});
